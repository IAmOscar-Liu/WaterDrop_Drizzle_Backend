import { createHash, randomUUID } from "node:crypto";
import fs from "node:fs/promises";
import type { z } from "zod";
import { productValidation } from "../middleware/admin/product";
import { inspectChatFile } from "../lib/chatMultipart";
import { uploadFile, deleteFile } from "../lib/cloudflare";
import { CustomError, handleServiceError } from "../lib/error";
import { assertProductMultipartAccess, createProduct, updateProduct, findProductMultipartReplay, ProductMultipartRequest } from "../repository/product";

type Payload = z.infer<typeof productValidation.multipartCreateBody> | z.infer<typeof productValidation.multipartUpdateBody>;
type Input = { payload: Payload; files: Express.Multer.File[]; accountId: string; requestKey: string; productId?: string };
const defaults = { authorize: assertProductMultipartAccess, replay: findProductMultipartReplay,
  create: createProduct, update: updateProduct, upload: uploadFile, remove: deleteFile };

function stableJson(value: unknown): string {
  if (Array.isArray(value)) return `[${value.map(stableJson).join(",")}]`;
  if (value && typeof value === "object") return `{${Object.entries(value).filter(([, item]) => item !== undefined)
    .sort(([a], [b]) => a.localeCompare(b)).map(([key, item]) => `${JSON.stringify(key)}:${stableJson(item)}`).join(",")}}`;
  return JSON.stringify(value);
}

export function resolveProductImages(payload: Payload, urls: Map<string, string>) {
  const used = new Set<string>();
  const resolve = (image: z.infer<typeof import("../middleware/admin/product").productImageInput>) => {
    if (typeof image === "string") return image;
    const url = urls.get(image.fileId);
    if (!url) throw new CustomError("Image reference is missing from fileIds", 400, "VALIDATION_FAILED");
    used.add(image.fileId);
    return url;
  };
  const { fileIds, ...data } = payload;
  const resolved = { ...data,
    ...(payload.avatar !== undefined ? { avatar: payload.avatar === null ? null : resolve(payload.avatar) } : {}),
    ...(payload.images !== undefined ? { images: payload.images?.map(resolve) ?? null } : {}),
    ...(payload.variants !== undefined ? { variants: payload.variants.map((variant) => ({ ...variant,
      ...(variant.images !== undefined ? { images: variant.images?.map(resolve) ?? null } : {}),
    })) } : {}),
  };
  if (fileIds.some((id) => !used.has(id))) throw new CustomError("Every uploaded file must be referenced by avatar or images", 400, "VALIDATION_FAILED");
  return resolved;
}

export function createProductMultipartWriter(deps = defaults) {
  return async (input: Input) => {
    const keys: string[] = [];
    let committed = false;
    let request: ProductMultipartRequest | undefined;
    const cleanup = async () => {
      await Promise.all(keys.map(async (key) => {
        try { await deps.remove(key); }
        catch { console.error("Product multipart object cleanup failed", { key }); }
      }));
    };
    try {
      await deps.authorize(input.accountId, input.productId, input.payload.sellerId);
      if (!input.files.length || input.files.length > 20 || input.files.length !== input.payload.fileIds.length) {
        throw new CustomError("fileIds must match the 1–20 uploaded files in order", 400, "VALIDATION_FAILED");
      }
      const placeholders = new Map(input.payload.fileIds.map((id) => [id, `https://multipart.invalid/${id}`]));
      const preliminary = resolveProductImages(input.payload, placeholders);
      if (input.productId) productValidation.updateBody.parse(preliminary);
      else productValidation.createBody.parse(preliminary);
      const inspected: Awaited<ReturnType<typeof inspectChatFile>>[] = [];
      for (const file of input.files) {
        if (file.size > 10 * 1024 * 1024) throw new CustomError("Product image exceeds 10 MiB", 413);
        const info = await inspectChatFile(file);
        if (info.category !== "images") throw new CustomError("Only image files are accepted for products", 400, "VALIDATION_FAILED");
        inspected.push(info);
      }
      if (inspected.reduce((sum, info) => sum + info.size, 0) > 50 * 1024 * 1024) throw new CustomError("Product uploads exceed 50 MiB", 413);
      request = { key: `product-multipart:${input.accountId}:${input.requestKey}`,
        path: input.productId ? `product/${input.productId}` : "product/create",
        fingerprint: createHash("sha256").update(stableJson({ payload: input.payload,
          files: inspected.map(({ digest, mimeType, size }) => ({ digest, mimeType, size })),
        })).digest("hex") };
      const existing = await deps.replay(request, input.accountId);
      if (existing) return existing;
      const id = input.productId ?? randomUUID();
      const urls = new Map<string, string>();
      let next = 0;
      const results = await Promise.allSettled(Array.from({ length: Math.min(5, input.files.length) }, async () => {
        while (next < input.files.length) {
          const index = next++, file = input.files[index], info = inspected[index];
          const key = `images/product/${id}/${randomUUID()}${info.extension}`;
          keys.push(key);
          const url = await deps.upload({ localPath: file.path, key, mimetype: info.mimeType });
          urls.set(input.payload.fileIds[index], url);
        }
      }));
      const failed = results.find((result) => result.status === "rejected");
      if (failed?.status === "rejected") throw failed.reason;
      const resolved = resolveProductImages(input.payload, urls);
      try {
        let product;
        if (input.productId) {
          const { categoryIds, variants, ...data } = productValidation.updateBody.parse(resolved);
          product = await deps.update(id, data, categoryIds, variants, input.accountId, request);
        } else {
          const { categoryIds, variants, ...data } = productValidation.createBody.parse(resolved);
          product = await deps.create({ ...data, id }, categoryIds, variants, input.accountId, request);
        }
        if (!product) throw new CustomError("Product not found", 404);
        committed = true;
        if (request.replayed) await cleanup();
        return product;
      } catch (error) {
        if (error instanceof CustomError) throw error;
        try {
          const saved = await deps.replay(request, input.accountId);
          if (saved) { committed = true; return saved; }
        } catch (lookupError) {
          if (lookupError instanceof CustomError && lookupError.code === "IDEMPOTENCY_KEY_CONFLICT") throw error;
          committed = true;
          console.error("Product multipart commit uncertain; retaining uploaded objects", { key: request.key });
        }
        throw error;
      }
    } catch (error) {
      if (!committed) await cleanup();
      throw error;
    } finally {
      await Promise.all(input.files.map((file) => fs.unlink(file.path).catch((error: NodeJS.ErrnoException) => {
        if (error.code !== "ENOENT") console.error("Product multipart temporary cleanup failed", error);
      })));
    }
  };
}

const write = createProductMultipartWriter();
export default {
  async write(input: Input) {
    try { return { success: true as const, data: await write(input) }; }
    catch (error) { return handleServiceError(error); }
  },
};
