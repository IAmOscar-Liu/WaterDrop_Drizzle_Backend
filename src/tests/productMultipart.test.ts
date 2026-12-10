import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import fs from "node:fs/promises";
import os from "node:os";
import express, { ErrorRequestHandler } from "express";
import { AddressInfo } from "node:net";
import { createProductMultipartWriter } from "../services/productMultipart";
import { createMultipartUpload } from "../middleware/multipart";
import { validateProductMultipartKey } from "../middleware/admin/productMultipart";
import { productValidation } from "../middleware/admin/product";
import { CustomError } from "../lib/error";
import { client } from "../lib/initDB";

async function run() {
  const accountId = randomUUID(), fileId = randomUUID(), secondFileId = randomUUID();
  const png = Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+jGZkAAAAASUVORK5CYII=", "base64");
  const uploads: string[] = [], removals: string[] = [];
  const records = new Map<string, any>();
  const requests = new Map<string, { fingerprint: string; path: string; productId: string }>();
  let failUpload = false, failWrite = false, denyAccess = false, concurrentReplay = false, loseResponse = false;
  let inFlight = 0, peak = 0;
  const deps: Parameters<typeof createProductMultipartWriter>[0] = {
    authorize: async () => { if (denyAccess) throw new CustomError("Forbidden", 403); },
    upload: async ({ key }) => {
      uploads.push(key); inFlight++; peak = Math.max(peak, inFlight);
      await new Promise((resolve) => setTimeout(resolve, 2)); inFlight--;
      if (failUpload) throw new Error("Storage unavailable");
      return `https://storage.test/${key}`;
    },
    remove: async (key) => { removals.push(key); },
    replay: async (request) => {
      const row = requests.get(request.key);
      if (!row) return null;
      if (row.fingerprint !== request.fingerprint || row.path !== request.path) throw new CustomError("Conflict", 409, "IDEMPOTENCY_KEY_CONFLICT");
      return records.get(row.productId);
    },
    create: async (data, categoryIds, variants, _actor, request) => {
      if (failWrite) throw new CustomError("Invalid variant", 400);
      const id = concurrentReplay ? "winner" : data.id!;
      request!.replayed = concurrentReplay;
      const product: any = { ...data, id, variants, categoryIds };
      records.set(id, product);
      requests.set(request!.key, { fingerprint: request!.fingerprint, path: request!.path, productId: id });
      if (loseResponse) throw new Error("Commit response lost");
      return product;
    },
    update: async (id, data, categoryIds, variants, _actor, request) => {
      if (failWrite) throw new CustomError("Invalid variant", 400);
      const product: any = { ...records.get(id), ...data, id, ...(variants ? { variants } : {}), categoryIds };
      records.set(id, product);
      requests.set(request!.key, { fingerprint: request!.fingerprint, path: request!.path, productId: id });
      return product;
    },
  };
  const write = createProductMultipartWriter(deps);
  const app = express();
  const upload = (schema: typeof productValidation.multipartCreateBody | typeof productValidation.multipartUpdateBody) => createMultipartUpload({
    schema, maxFiles: 20, fileBytes: 10 * 1024 * 1024, totalBytes: 50 * 1024 * 1024,
    requestBytes: 50 * 1024 * 1024, payloadBytes: 1024 * 1024,
  });
  app.post("/create", validateProductMultipartKey, upload(productValidation.multipartCreateBody), async (req, res, next) => {
    try { res.json(await write({ accountId, requestKey: res.locals.productMultipartKey, files: req.files as Express.Multer.File[], payload: req.body })); }
    catch (error) { next(error); }
  });
  app.put("/:id", validateProductMultipartKey, upload(productValidation.multipartUpdateBody), async (req, res, next) => {
    try { res.json(await write({ accountId, productId: req.params.id, requestKey: res.locals.productMultipartKey, files: req.files as Express.Multer.File[], payload: req.body })); }
    catch (error) { next(error); }
  });
  app.use(((error, _req, res, _next) => res.status(error.statusCode ?? 500).json({ code: error.code })) as ErrorRequestHandler);
  const server = app.listen(0, "127.0.0.1");
  await new Promise<void>((resolve) => server.once("listening", resolve));
  const base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  const request = async (payload: Record<string, unknown>, key = randomUUID(), id?: string, files = [png]) => {
    const form = new FormData(); form.set("payload", JSON.stringify(payload));
    files.forEach((file) => form.append("files", new Blob([file], { type: "image/png" }), "商品.png"));
    const response = await fetch(`${base}/${id ?? "create"}`, { method: id ? "PUT" : "POST", body: form, headers: { "Idempotency-Key": key } });
    return { status: response.status, body: await response.json() as any };
  };
  const input = { sellerId: accountId, name: "測試商品", description: "商品說明", fileIds: [fileId], avatar: { fileId },
    images: [{ fileId }], variants: [{ price: 100, stock: 2, images: [{ fileId }] }] };
  try {
    const key = randomUUID();
    const created = await request(input, key);
    assert.equal(created.status, 200);
    assert.equal(uploads.length, 1, "Reuse one image across cover/product/variant without duplicate upload");
    assert(uploads[0].startsWith(`images/product/${created.body.id}/`));
    assert.equal(created.body.avatar, created.body.images[0]);
    assert.equal(created.body.variants[0].images[0], created.body.avatar);
    assert.equal((await request(input, key)).body.id, created.body.id);
    assert.equal(uploads.length, 1, "Retry must not upload again");
    assert.equal((await request({ ...input, name: "不同商品" }, key)).status, 409);
    const retained = Array.from({ length: 25 }, (_, i) => `https://storage.test/retained-${i}.png`);
    const updated = await request({ fileIds: [fileId, secondFileId], images: [...retained, { fileId: secondFileId }, { fileId }],
      variants: [{ id: randomUUID(), images: [{ fileId }, retained[0]] }] }, randomUUID(), created.body.id, [png, png]);
    assert.equal(updated.status, 200);
    assert.equal(updated.body.images.length, 27, "Retained images are not counted against the new-upload limit");
    assert(updated.body.images[25].endsWith(uploads[2]));
    assert.equal(updated.body.variants[0].images[0], updated.body.images[26]);
    assert.deepEqual(updated.body.images.slice(0, 25), retained);
    const cleared = await request({ fileIds: [fileId], avatar: { fileId }, images: [] }, randomUUID(), created.body.id);
    assert.deepEqual(cleared.body.images, []);
    assert.equal(cleared.body.variants.length, updated.body.variants.length, "Omitted variants must stay intact");
    assert(!removals.includes(uploads[0]), "Replacing references never deletes previously saved objects");
    const count = uploads.length;
    for (const payload of [ { ...input, fileIds: [fileId, fileId] }, { ...input, images: [{ fileId: secondFileId }] },
      { ...input, avatar: null, images: [], variants: [{ price: 100, stock: 2 }] }, { ...input, form_uuid: randomUUID() } ]) {
      assert.equal((await request(payload)).status, 400);
    }
    assert.equal((await request(input, randomUUID(), undefined, [Buffer.from("not an image")])).status, 400);
    assert.equal((await request(input, randomUUID(), undefined, [Buffer.alloc(10 * 1024 * 1024 + 1)])).status, 413);
    assert.equal((await request({ ...input, fileIds: Array.from({ length: 21 }, () => randomUUID()) }, randomUUID(), undefined, Array.from({ length: 21 }, () => png))).status, 400);
    const largeIds = Array.from({ length: 6 }, () => randomUUID());
    assert.equal((await request({ ...input, fileIds: largeIds, images: largeIds.map((fileId) => ({ fileId })),
      avatar: null, variants: [{ price: 100, stock: 2 }] }, randomUUID(), undefined,
      Array.from({ length: 6 }, () => Buffer.alloc(9 * 1024 * 1024, 65)))).status, 413, "Whole-request cap applies even when each file is below 10 MiB");
    assert.equal(uploads.length, count, "Reject invalid requests before R2 uploads");
    denyAccess = true; assert.equal((await request(input)).status, 403); denyAccess = false;
    let before = uploads.length;
    failUpload = true; assert.equal((await request(input)).status, 500); failUpload = false;
    assert(uploads.slice(before).every((key) => removals.includes(key)));
    before = uploads.length;
    failWrite = true; assert.equal((await request(input)).status, 400); failWrite = false;
    assert(uploads.slice(before).every((key) => removals.includes(key)));
    before = uploads.length;
    concurrentReplay = true; assert.equal((await request(input)).status, 200); concurrentReplay = false;
    assert(uploads.slice(before).every((key) => removals.includes(key)));
    before = uploads.length;
    loseResponse = true; assert.equal((await request(input)).status, 200); loseResponse = false;
    assert(uploads.slice(before).every((key) => !removals.includes(key)));
    const maximumIds = Array.from({ length: 20 }, () => randomUUID());
    const maximum = await request({ ...input, fileIds: maximumIds, images: maximumIds.map((fileId) => ({ fileId })),
      avatar: null, variants: [{ price: 100, stock: 2 }] }, randomUUID(), undefined, Array.from({ length: 20 }, () => png));
    assert.equal(maximum.status, 200);
    assert.equal(maximum.body.images.length, 20);
    assert(peak > 1 && peak <= 5);
    const noKey = new FormData(); noKey.set("payload", JSON.stringify(input)); noKey.append("files", new Blob([png]), "p.png");
    assert.equal((await fetch(`${base}/create`, { method: "POST", body: noKey })).status, 400);
    assert.equal((await fs.readdir(os.tmpdir())).filter((name) => name.startsWith("waterdrop-upload-")).length, 0);
    console.log("Product multipart workflow: image mapping/order, shared images, retained images, retries, limits, validation, concurrency and cleanup passed");
  } finally {
    await new Promise<void>((resolve) => server.close(() => resolve()));
    await client.end();
  }
}
run().catch((error) => { console.error(error); process.exitCode = 1; });
