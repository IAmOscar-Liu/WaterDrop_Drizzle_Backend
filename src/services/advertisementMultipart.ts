import { createHash, randomUUID } from "node:crypto";
import fs from "node:fs/promises";
import type { z } from "zod";
import { advertisementValidation } from "../middleware/admin/advertisement";
import { inspectChatFile } from "../lib/chatMultipart";
import { uploadFile, deleteFile } from "../lib/cloudflare";
import { CustomError, handleServiceError } from "../lib/error";
import { createAdvertisement } from "../repository/advertisement";
import { assertAdvertisementMultipartAccess, assertAdvertisementCreateAvailable, findAdvertisementMultipartReplay, updateAdvertisementMultipart } from "../repository/advertisementMultipart";
import { MultipartRequest } from "../repository/multipartRequest";

type Payload = z.infer<typeof advertisementValidation.multipartCreateBody> | z.infer<typeof advertisementValidation.multipartUpdateBody>;
type Input = { payload: Payload; files: Express.Multer.File[]; accountId: string; requestKey: string; advertisementId?: string };
const defaults = { authorize: assertAdvertisementMultipartAccess, available: assertAdvertisementCreateAvailable,
  replay: findAdvertisementMultipartReplay, create: createAdvertisement, update: updateAdvertisementMultipart,
  upload: uploadFile, remove: deleteFile };

export function createAdvertisementMultipartWriter(deps = defaults) {
  return async (input: Input) => {
    let key: string | undefined;
    let committed = false;
    const cleanup = async () => {
      if (!key) return;
      try { await deps.remove(key); }
      catch { console.error("Advertisement multipart object cleanup failed", { key }); }
    };
    try {
      const productId = await deps.authorize(input.accountId, input.advertisementId,
        "productId" in input.payload ? input.payload.productId : undefined);
      if (input.files.length !== 1) throw new CustomError("Exactly one video file is required", 400, "VALIDATION_FAILED");
      const file = input.files[0];
      const info = await inspectChatFile(file);
      if (info.category !== "videos") throw new CustomError("Advertisement uploads must contain a video", 400, "VALIDATION_FAILED");
      const request: MultipartRequest = {
        key: `advertisement-multipart:${input.accountId}:${input.requestKey}`,
        path: input.advertisementId ? `advertisement/${input.advertisementId}` : "advertisement/create",
        fingerprint: createHash("sha256").update(JSON.stringify({ payload: input.payload,
          video: { digest: info.digest, mimeType: info.mimeType, size: info.size },
        })).digest("hex"),
      };
      const existing = await deps.replay(request, input.accountId);
      if (existing) return existing;
      if (!input.advertisementId) await deps.available(productId);
      const id = input.advertisementId ?? randomUUID();
      key = `videos/advertisement/${id}/${randomUUID()}${info.extension}`;
      const videoUrl = await deps.upload({ localPath: file.path, key, mimetype: info.mimeType });
      try {
        let advertisement;
        if (input.advertisementId) {
          const data = advertisementValidation.multipartUpdateBody.parse(input.payload);
          advertisement = await deps.update(id, { ...data, video_url: videoUrl }, input.accountId, request);
        } else {
          const data = advertisementValidation.multipartCreateBody.parse(input.payload);
          advertisement = await deps.create({ ...data, id, video_url: videoUrl }, input.accountId, request);
        }
        if (!advertisement) throw new CustomError("Advertisement not found", 404);
        committed = true;
        if (request.replayed) await cleanup();
        return advertisement;
      } catch (error) {
        if (error instanceof CustomError) throw error;
        // Resolve a lost commit response before deciding whether to delete a video.
        try {
          const saved = await deps.replay(request, input.accountId);
          if (saved) { committed = true; return saved; }
          // A missing row on another connection is not proof that an in-flight
          // COMMIT failed. Prefer an orphan over deleting a potentially saved video.
          committed = true;
          console.error("Advertisement multipart commit uncertain; retaining video", { key });
        } catch (lookupError) {
          if (lookupError instanceof CustomError && lookupError.code === "IDEMPOTENCY_KEY_CONFLICT") throw error;
          committed = true;
          console.error("Advertisement multipart commit uncertain; retaining video", { key });
        }
        throw error;
      }
    } catch (error) {
      if (!committed) await cleanup();
      throw error;
    } finally {
      await Promise.all(input.files.map((file) => fs.unlink(file.path).catch((error: NodeJS.ErrnoException) => {
        if (error.code !== "ENOENT") console.error("Advertisement multipart temporary cleanup failed", error);
      })));
    }
  };
}

const write = createAdvertisementMultipartWriter();
export default {
  async write(input: Input) {
    try { return { success: true as const, data: await write(input) }; }
    catch (error) { return handleServiceError(error); }
  },
};
