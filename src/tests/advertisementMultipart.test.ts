import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import fs from "node:fs/promises";
import os from "node:os";
import express, { ErrorRequestHandler } from "express";
import { AddressInfo } from "node:net";
import { createAdvertisementMultipartWriter } from "../services/advertisementMultipart";
import { createMultipartUpload } from "../middleware/multipart";
import { validateAdvertisementMultipartKey } from "../middleware/admin/advertisementMultipart";
import { advertisementValidation } from "../middleware/admin/advertisement";
import { CustomError } from "../lib/error";
import { client } from "../lib/initDB";

async function run() {
  const accountId = randomUUID(), productId = randomUUID();
  const video = Buffer.from("000000186674797069736f6d0000020069736f6d69736f32", "hex");
  const png = Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+jGZkAAAAASUVORK5CYII=", "base64");
  const uploaded: string[] = [], removed: string[] = [];
  const records = new Map<string, any>(), requests = new Map<string, { fingerprint: string; path: string; resourceId: string }>();
  let denyAccess = false, denyCreate = false, failUpload = false, failWrite = false, loseResponse = false, concurrentReplay = false, uncertainWrite = false;
  const deps: Parameters<typeof createAdvertisementMultipartWriter>[0] = {
    authorize: async () => { if (denyAccess) throw new CustomError("Forbidden", 403); return productId; },
    available: async () => { if (denyCreate) throw new CustomError("Current ad exists", 409); },
    upload: async ({ key }) => { uploaded.push(key); if (failUpload) throw new Error("Storage unavailable"); return `https://storage.test/${key}`; },
    remove: async (key) => { removed.push(key); },
    replay: async (request) => {
      const row = requests.get(request.key);
      if (!row) return null;
      if (row.fingerprint !== request.fingerprint || row.path !== request.path) throw new CustomError("Conflict", 409, "IDEMPOTENCY_KEY_CONFLICT");
      return records.get(row.resourceId);
    },
    create: async (data, _actor, request) => {
      if (failWrite) throw new CustomError("Current ad exists", 409);
      if (uncertainWrite) throw new Error("Database connection lost during commit");
      request!.replayed = concurrentReplay;
      const record: any = concurrentReplay ? { ...data, id: randomUUID(), video_url: "https://storage.test/winner.mp4" } : data;
      records.set(record.id, record);
      requests.set(request!.key, { fingerprint: request!.fingerprint, path: request!.path, resourceId: record.id });
      if (loseResponse) throw new Error("Commit result lost");
      return record;
    },
    update: async (id, data, _actor, request) => {
      if (failWrite) throw new CustomError("Unavailable", 404);
      const record: any = { ...records.get(id), ...data };
      records.set(id, record);
      requests.set(request.key, { fingerprint: request.fingerprint, path: request.path, resourceId: id });
      return record;
    },
  };
  const write = createAdvertisementMultipartWriter(deps);
  const app = express();
  const upload = (schema: typeof advertisementValidation.multipartCreateBody | typeof advertisementValidation.multipartUpdateBody) => createMultipartUpload({ schema,
    maxFiles: 1, fileBytes: 50 * 1024 * 1024, totalBytes: 50 * 1024 * 1024, requestBytes: 50 * 1024 * 1024, payloadBytes: 64 * 1024 });
  app.post("/create", validateAdvertisementMultipartKey, upload(advertisementValidation.multipartCreateBody), async (req, res, next) => {
    try { res.json(await write({ payload: req.body, files: req.files as Express.Multer.File[], accountId, requestKey: res.locals.advertisementMultipartKey })); }
    catch (error) { next(error); }
  });
  app.put("/:id", validateAdvertisementMultipartKey, upload(advertisementValidation.multipartUpdateBody), async (req, res, next) => {
    try { res.json(await write({ payload: req.body, files: req.files as Express.Multer.File[], accountId, advertisementId: req.params.id, requestKey: res.locals.advertisementMultipartKey })); }
    catch (error) { next(error); }
  });
  app.use(((error, _req, res, _next) => res.status(error.statusCode ?? 500).json({ code: error.code })) as ErrorRequestHandler);
  const server = app.listen(0, "127.0.0.1");
  await new Promise<void>((resolve) => server.once("listening", resolve));
  const base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  const send = async (payload: Record<string, unknown>, key: string | undefined = randomUUID(), id?: string, files = [video], name = "廣告.mp4", type = "video/mp4") => {
    const body = new FormData(); body.set("payload", JSON.stringify(payload));
    files.forEach((file) => body.append("files", new Blob([file], { type }), name));
    const response = await fetch(`${base}/${id ?? "create"}`, { method: id ? "PUT" : "POST", body, headers: key ? { "Idempotency-Key": key } : {} });
    return { status: response.status, body: await response.json() as any };
  };
  const payload = { productId, title: "廣告測試", description: "影片說明" };
  try {
    const key = randomUUID();
    const first = await send(payload, key);
    assert.equal(first.status, 200);
    assert(first.body.video_url.startsWith(`https://storage.test/videos/advertisement/${first.body.id}/`));
    assert.equal(first.body.productId, productId);
    assert.equal((await send(payload, key)).body.id, first.body.id);
    assert.equal(uploaded.length, 1);
    assert.equal((await send({ ...payload, title: "不同標題" }, key)).status, 409);
    assert.equal((await send(payload, key, undefined, [Buffer.concat([video, Buffer.from("different")])])).status, 409);
    const second = await send({ description: null }, randomUUID(), first.body.id);
    assert.equal(second.status, 200);
    assert.equal(second.body.description, null);
    assert.equal(second.body.title, payload.title);
    assert.notEqual(second.body.video_url, first.body.video_url);
    assert(!removed.includes(uploaded[0]), "Old committed video must remain stored");
    const videoOnly = await send({}, randomUUID(), first.body.id);
    assert.equal(videoOnly.status, 200);
    assert.equal(videoOnly.body.title, payload.title);
    const count = uploaded.length;
    assert.equal((await send({ ...payload, video_url: "https://untrusted.test/override.mp4" })).status, 400);
    assert.equal((await send({ productId })).status, 400);
    assert.equal((await send({ productId }, randomUUID(), first.body.id)).status, 400);
    assert.equal((await send(payload, "bad")).status, 400);
    assert.equal((await send(payload, randomUUID(), undefined, [])).status, 400);
    assert.equal((await send(payload, randomUUID(), undefined, [video, video])).status, 400);
    assert.equal((await send(payload, randomUUID(), undefined, [png], "image.png", "image/png")).status, 400);
    assert.equal((await send(payload, randomUUID(), undefined, [Buffer.from("not a video")])).status, 400);
    assert.equal((await send(payload, randomUUID(), undefined, [Buffer.alloc(50 * 1024 * 1024)])).status, 413);
    assert.equal((await send({ ...payload, description: "a".repeat(70_000) })).status, 413);
    assert.equal(uploaded.length, count);
    denyAccess = true; assert.equal((await send(payload)).status, 403); denyAccess = false;
    denyCreate = true; assert.equal((await send(payload)).status, 409); denyCreate = false;
    assert.equal(uploaded.length, count);
    let before = uploaded.length;
    failUpload = true; assert.equal((await send(payload)).status, 500); failUpload = false;
    assert(uploaded.slice(before).every((key) => removed.includes(key)));
    before = uploaded.length;
    failWrite = true; assert.equal((await send(payload)).status, 409); failWrite = false;
    assert(uploaded.slice(before).every((key) => removed.includes(key)));
    before = uploaded.length;
    concurrentReplay = true; assert.equal((await send(payload)).status, 200); concurrentReplay = false;
    assert(uploaded.slice(before).every((key) => removed.includes(key)));
    before = uploaded.length;
    loseResponse = true; assert.equal((await send(payload)).status, 200); loseResponse = false;
    assert(uploaded.slice(before).every((key) => !removed.includes(key)));
    before = uploaded.length;
    uncertainWrite = true; assert.equal((await send(payload)).status, 500); uncertainWrite = false;
    assert(uploaded.slice(before).every((key) => !removed.includes(key)), "An unresolved commit must retain its video even if a concurrent read finds no row");
    const noKey = new FormData(); noKey.set("payload", JSON.stringify(payload)); noKey.append("files", new Blob([video]), "ad.mp4");
    assert.equal((await fetch(`${base}/create`, { method: "POST", body: noKey })).status, 400);
    assert.equal((await fs.readdir(os.tmpdir())).filter((name) => name.startsWith("waterdrop-upload-")).length, 0);
    console.log("Advertisement multipart workflow: single video, R2 paths, video-only updates, retries, limits, authorization and failure cleanup passed");
  } finally {
    await new Promise<void>((resolve) => server.close(() => resolve()));
    await client.end();
  }
}
run().catch((error) => { console.error(error); process.exitCode = 1; });
