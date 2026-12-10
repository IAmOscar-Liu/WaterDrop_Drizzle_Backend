import assert from "node:assert/strict";
import { AddressInfo } from "node:net";
import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { randomUUID } from "node:crypto";
import express, { ErrorRequestHandler } from "express";
import { uploadChatAttachments } from "../middleware/chatMultipart";
import { createChatMultipartSender } from "../services/chatMultipart";
import { CustomError } from "../lib/error";
import { client } from "../lib/initDB";

async function run() {
  const temp = await fs.mkdtemp(path.join(os.tmpdir(), "chat-multipart-test-"));
  const uploaded: string[] = [], removed: string[] = [];
  const saved = new Map<string, { fingerprint: string; message: any }>();
  let uploadsInFlight = 0, peakUploads = 0, failUpload = false, denyAccess = false, failWrite = false;
  let replayWinner = false, loseCommitResponse = false, deleteOnLostResponse = false;
  process.env.R2_PUBLIC_URL = "https://storage.test";
  const deps: Parameters<typeof createChatMultipartSender>[0] = {
    authorize: async () => { if (denyAccess) throw new CustomError("Unavailable", 404); },
    upload: async ({ key }) => {
      uploaded.push(key);
      uploadsInFlight++;
      peakUploads = Math.max(peakUploads, uploadsInFlight);
      await new Promise((resolve) => setTimeout(resolve, 5));
      uploadsInFlight--;
      if (failUpload && key.startsWith("images/")) throw new Error("Storage offline");
      return `https://storage.test/${key}`;
    },
    remove: async (key) => { removed.push(key); },
    replay: async (input) => {
      const previous = saved.get(input.clientMessageId);
      if (previous && previous.fingerprint !== input.requestFingerprint) throw new CustomError("Conflict", 409, "CLIENT_MESSAGE_ID_CONFLICT");
      return previous?.message ?? null;
    },
    send: async (input) => {
      if (failWrite) throw new CustomError("Reply unavailable", 404, "CHAT_REPLY_TARGET_UNAVAILABLE");
      const message: any = { id: randomUUID(), chatRoomId: input.chatRoomId, content: input.content ?? null,
        clientMessageId: input.clientMessageId, replyToMessageId: input.replyToMessageId ?? null,
        attachments: input.attachments, version: 1 };
      if (replayWinner) message.attachments = [{ url: "https://storage.test/files/chat/winner.pdf" }];
      saved.set(input.clientMessageId!, { fingerprint: input.requestFingerprint!, message });
      if (loseCommitResponse) {
        if (deleteOnLostResponse) { message.isDeleted = true; message.attachments = []; }
        throw new Error("Commit response lost");
      }
      return { message, replayed: replayWinner };
    },
  };
  const sender = createChatMultipartSender(deps);
  const app = express();
  app.post("/send", uploadChatAttachments, async (req, res, next) => {
    try { res.json({ success: true, data: await sender({ ...req.body, userId: "user", chatRoomId: "room", files: req.files as Express.Multer.File[] }) }); }
    catch (error) { next(error); }
  });
  app.use(((error, _req, res, _next) => res.status(error.statusCode ?? 500).json({ code: error.code, message: error.message })) as ErrorRequestHandler);
  const server = app.listen(0, "127.0.0.1");
  await new Promise<void>((resolve) => server.once("listening", resolve));
  const url = `http://127.0.0.1:${(server.address() as AddressInfo).port}/send`;
  const pdf = Buffer.from("%PDF-1.4\n%%EOF"), png = Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+jGZkAAAAASUVORK5CYII=", "base64");
  const batch = [{ bytes: pdf, name: "報價單.pdf", type: "application/pdf" },
    { bytes: png, name: "photo.png", type: "image/png" },
    { bytes: Buffer.from("hello"), name: "note.txt", type: "text/plain" },
    { bytes: Buffer.from("000000186674797069736f6d0000020069736f6d69736f32", "hex"), name: "movie.mp4", type: "video/mp4" }];
  const send = async (id: string, files = batch, extra: Record<string, unknown> = {}, raw?: string) => {
    const body = new FormData();
    body.set("payload", raw ?? JSON.stringify({ senderType: "user", clientMessageId: id, content: null, ...extra }));
    for (const file of files) body.append("files", new Blob([file.bytes], { type: file.type }), file.name);
    const response = await fetch(url, { method: "POST", body });
    return { status: response.status, body: await response.json() as any };
  };
  try {
    const id = randomUUID(), reply = randomUUID();
    const result = await send(id, batch, { replyToMessageId: reply });
    assert.equal(result.status, 200);
    assert.deepEqual(result.body.data.attachments.map((file: any) => file.name), batch.map((file) => file.name));
    assert.equal(result.body.data.replyToMessageId, reply);
    assert(uploaded.some((key) => key.startsWith("images/chat/room/")));
    assert(uploaded.some((key) => key.startsWith("files/chat/room/")));
    assert(uploaded.some((key) => key.startsWith("videos/chat/room/")));
    assert(peakUploads > 1 && peakUploads <= 3);
    const count = uploaded.length;
    assert.equal((await send(id, batch, { replyToMessageId: reply })).body.data.id, result.body.data.id);
    assert.equal(uploaded.length, count, "Replay must not upload again");
    saved.get(id)!.message.content = "edited since send";
    assert.equal((await send(id, batch, { replyToMessageId: reply })).body.data.content, "edited since send");
    assert.equal((await send(id, batch, { content: "changed" })).status, 409);
    assert.equal((await send(id, [{ ...batch[0], bytes: Buffer.from("%PDF-1.4\ndifferent") }])).status, 409);
    assert.equal((await send(randomUUID(), [], {})).status, 400);
    assert.equal((await send(randomUUID(), batch, {}, "{bad")).status, 400);
    assert.equal((await send(randomUUID(), batch, { senderType: "seller" })).status, 400);
    assert.equal((await send(randomUUID(), batch, { attachments: [] })).status, 400);
    assert.equal((await send(randomUUID(), batch, { requestFingerprint: "forged" })).status, 400);
    assert.equal((await send(randomUUID(), [{ ...batch[1], type: "text/plain" }])).status, 400);
    assert.equal((await send(randomUUID(), batch, {}, "a".repeat(70_000))).status, 413);
    assert.equal((await send(randomUUID(), Array.from({ length: 21 }, () => batch[0]))).status, 400);
    assert.equal((await send(randomUUID(), [{ ...batch[0], bytes: Buffer.from("not PDF") }])).status, 400);
    assert.equal(uploaded.length, count, "Invalid batches must not upload");
    denyAccess = true;
    assert.equal((await send(randomUUID())).status, 404);
    denyAccess = false;
    assert.equal(uploaded.length, count);
    failUpload = true;
    assert.equal((await send(randomUUID())).status, 500);
    failUpload = false;
    assert(uploaded.slice(count).every((key) => removed.includes(key)), "Partial uploads must be cleaned");
    let before = uploaded.length;
    failWrite = true;
    assert.equal((await send(randomUUID())).status, 404);
    failWrite = false;
    assert(uploaded.slice(before).every((key) => removed.includes(key)), "Rejected sends must clean uploads");
    before = uploaded.length;
    replayWinner = true;
    assert.equal((await send(randomUUID())).status, 200);
    replayWinner = false;
    assert(uploaded.slice(before).every((key) => removed.includes(key)), "Concurrent replay cleans loser files");
    before = uploaded.length;
    loseCommitResponse = true;
    assert.equal((await send(randomUUID())).status, 200);
    loseCommitResponse = false;
    assert(uploaded.slice(before).every((key) => !removed.includes(key)), "Ambiguous success retains referenced objects");
    before = uploaded.length;
    loseCommitResponse = true;
    deleteOnLostResponse = true;
    assert.equal((await send(randomUUID())).status, 200);
    loseCommitResponse = false;
    deleteOnLostResponse = false;
    assert(uploaded.slice(before).every((key) => !removed.includes(key)), "Deleted replay must retain committed objects hidden by redaction");
    const maximumBatch = await send(randomUUID(), Array.from({ length: 20 }, () => batch[0]));
    assert.equal(maximumBatch.status, 200);
    assert.equal(maximumBatch.body.data.attachments.length, 20);
    // The limit is combined across streams, not simply a per-file limit.
    assert.equal((await send(randomUUID(), [
      { ...batch[2], bytes: Buffer.alloc(26 * 1024 * 1024, 65) },
      { ...batch[2], bytes: Buffer.alloc(25 * 1024 * 1024, 65) },
    ])).status, 413);
    assert.equal((await fetch(url, { method: "POST", headers: { "content-type": "application/json" }, body: "{}" })).status, 415);
    const remaining = (await fs.readdir(os.tmpdir())).filter((name) => name.startsWith("waterdrop-upload-"));
    assert.equal(remaining.length, 0, "Parser/service must remove all local temporary files");
    console.log("Multipart chat: batches, ordering, Unicode, replies, idempotency, content validation, authorization, limits and failure cleanup passed");
  } finally {
    await new Promise<void>((resolve) => server.close(() => resolve()));
    await fs.rm(temp, { recursive: true, force: true });
    await client.end();
  }
}
run().catch((error) => { console.error(error); process.exitCode = 1; });
