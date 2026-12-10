import { createHash, randomUUID } from "node:crypto";
import fs from "node:fs/promises";
import { uploadFile, deleteFile } from "../lib/cloudflare";
import { documentDisposition } from "../lib/documentUpload";
import { inspectChatFile } from "../lib/chatMultipart";
import { assertChatroomUploadAccess, findChatMessageRetry, getChatRoomById, sendAdminSyncChatMessage, sendSyncChatMessage } from "../repository/chatroom";
import { CustomError, handleServiceError } from "../lib/error";
import type { z } from "zod";
import type { chatMultipartPayload } from "../middleware/chatMultipart";

type Input = Omit<z.infer<typeof chatMultipartPayload>, "senderType"> & { senderType?: "user" | "seller" | "admin"; actorKind?: "user" | "account"; userId: string; chatRoomId: string; files: Express.Multer.File[] };
async function sendMultipartMessage(input: Omit<Parameters<typeof sendSyncChatMessage>[0], "senderType"> & { senderType?: "user" | "seller" | "admin" }) {
  if (input.actor.kind === "user") return sendSyncChatMessage({ ...input, senderType: "user" });
  const result = await sendAdminSyncChatMessage({ ...input, senderType: input.senderType === "user" ? undefined : input.senderType });
  if (!result.replayed) void getChatRoomById(input.chatRoomId, input.actor).then(async (room) => {
    const { sendChatMessagePush } = await import("./chatroomNotification");
    if (room) return sendChatMessagePush({ room, senderType: result.message.senderType, content: input.content, attachments: input.attachments });
  }).catch(() => console.error("[admin-chat] Multipart push failed; message remains saved."));
  return result;
}
const defaults = { upload: uploadFile, remove: deleteFile, authorize: assertChatroomUploadAccess,
  replay: findChatMessageRetry, send: sendMultipartMessage };

// Injection keeps workflow/failure tests independent of live R2 credentials.
export function createChatMultipartSender(deps = defaults) {
  return async (input: Input) => {
    const actor = { kind: input.actorKind ?? "user", id: input.userId };
    const keys: string[] = [];
    const uploadedUrls = new Map<string, string>();
    let committed = false;
    const cleanupRemote = async (keep: Set<string> = new Set()) => {
      await Promise.all(keys.filter((key) => !keep.has(key)).map(async (key) => {
        try { await deps.remove(key); }
        catch { console.error("Chat attachment cleanup failed", { key }); }
      }));
    };
    const retainedKeys = (message: Awaited<ReturnType<typeof findChatMessageRetry>>) => new Set(
      (message?.attachments ?? []).map((attachment) => uploadedUrls.get(attachment.url) ?? ""),
    );
    try {
      // Authorize before reading content or making any R2 requests. Persistence
      // rechecks access and reply validity transactionally after uploads finish.
      await deps.authorize(input.chatRoomId, actor, input.senderType);
      const inspected: Awaited<ReturnType<typeof inspectChatFile>>[] = [];
      for (const file of input.files) inspected.push(await inspectChatFile(file));
      const requestFingerprint = createHash("sha256").update(JSON.stringify({
        multipart: 1, content: input.content ?? null, replyToMessageId: input.replyToMessageId ?? null,
        files: inspected.map(({ name, mimeType, size, digest }) => ({ name, mimeType, size, digest })),
      })).digest("hex");
      const retry = { actor, chatRoomId: input.chatRoomId, clientMessageId: input.clientMessageId, requestFingerprint };
      const existing = await deps.replay(retry);
      if (existing) return existing;
      const attachments: { url: string; name: string; mimeType: string; size: number }[] = new Array(input.files.length);
      // Limit parallel storage requests and settle every upload before cleanup.
      let next = 0;
      const workers = Array.from({ length: Math.min(3, input.files.length) }, async () => {
        while (next < input.files.length) {
          const index = next++;
          const file = input.files[index], info = inspected[index];
          const key = `${info.category}/chat/${input.chatRoomId}/${randomUUID()}${info.extension}`;
          keys.push(key);
          const url = await deps.upload({ localPath: file.path, key, mimetype: info.mimeType,
            ...(info.category === "files" ? { contentDisposition: documentDisposition(info.name) } : {}) });
          uploadedUrls.set(url, key);
          attachments[index] = { url, name: info.name, mimeType: info.mimeType, size: info.size };
        }
      });
      const results = await Promise.allSettled(workers);
      const failed = results.find((result) => result.status === "rejected");
      if (failed?.status === "rejected") throw failed.reason;
      try {
        const result = await deps.send({ ...retry, senderType: input.senderType, content: input.content,
          replyToMessageId: input.replyToMessageId, attachments });
        committed = true;
        // Another concurrent identical request may have won; discard only this
        // attempt's unused uploads, never the winner's objects.
        if (result.replayed) await cleanupRemote(retainedKeys(result.message));
        return result.message;
      } catch (error) {
        if (error instanceof CustomError) throw error;
        // Resolve an ambiguous commit before deleting objects. If DB access
        // itself fails, preserve uploads rather than risk deleting a sent file.
        try {
          const saved = await deps.replay(retry);
          if (saved) {
            committed = true;
            // A deleted message's public projection hides its attachments.
            // Preserve this attempt's objects when commit status was ambiguous.
            return saved;
          }
        } catch (lookupError) {
          if (lookupError instanceof CustomError && lookupError.code === "CLIENT_MESSAGE_ID_CONFLICT") throw error;
          committed = true;
          console.error("Chat send result uncertain; retaining attachment objects", { clientMessageId: input.clientMessageId });
        }
        throw error;
      }
    } catch (error) {
      if (!committed) await cleanupRemote();
      throw error;
    } finally {
      await Promise.all(input.files.map((file) => fs.unlink(file.path).catch((error: NodeJS.ErrnoException) => {
        if (error.code !== "ENOENT") console.error("Chat upload temporary cleanup failed", error);
      })));
    }
  };
}

const send = createChatMultipartSender();
export default {
  async send(input: Input) {
    try { return { success: true as const, data: await send(input) }; }
    catch (error) { return handleServiceError(error); }
  },
};
