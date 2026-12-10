import { randomUUID } from "node:crypto";
import fs from "node:fs/promises";
import { inspectChatFile } from "../lib/chatMultipart";
import { uploadFile, deleteFile } from "../lib/cloudflare";
import { CustomError } from "../lib/error";

export const accountAvatarStorage = { upload: uploadFile, remove: deleteFile };

// The repository receives the final URL in its normal transaction. Do not delete
// an object on an uncertain commit; it may already be referenced by the account.
export async function saveWithAccountAvatar<T>(accountId: string, file: Express.Multer.File | undefined,
  save: (url?: string) => Promise<T>) {
  if (!file) return save();
  let key: string | undefined;
  let writing = false;
  try {
    if (file.size > 10 * 1024 * 1024) throw new CustomError("Avatar exceeds 10 MiB", 413);
    const info = await inspectChatFile(file);
    if (info.category !== "images") throw new CustomError("Avatar must be an image", 400);
    key = `images/account/${accountId}/${randomUUID()}${info.extension}`;
    const url = await accountAvatarStorage.upload({ localPath: file.path, key, mimetype: info.mimeType });
    writing = true;
    return await save(url);
  } catch (error) {
    if (key && (!writing || error instanceof CustomError)) {
      try { await accountAvatarStorage.remove(key); }
      catch { console.error("Account avatar cleanup failed", { key }); }
    }
    throw error;
  } finally {
    await fs.unlink(file.path).catch(() => undefined);
  }
}
