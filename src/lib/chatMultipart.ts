import { createHash } from "node:crypto";
import { createReadStream } from "node:fs";
import { fileTypeFromFile } from "file-type";
import path from "node:path";
import { DOCUMENT_MIME_TYPES, documentFilename, validateDocument } from "./documentUpload";
import { CustomError } from "./error";

export const MAX_CHAT_FILES = 20;
export const MAX_CHAT_UPLOAD_BYTES = 50 * 1024 * 1024;
export const MAX_CHAT_PAYLOAD_BYTES = 64 * 1024;

export async function inspectChatFile(file: Express.Multer.File) {
  if (!file.size || file.size > MAX_CHAT_UPLOAD_BYTES) throw new CustomError("Invalid attachment size", file.size ? 413 : 400);
  const name = documentFilename(file.originalname);
  const extension = path.extname(name).toLowerCase();
  let mimeType: string;
  let storedExtension = extension;
  let category: "files" | "images" | "videos";
  if (DOCUMENT_MIME_TYPES[extension]) {
    mimeType = await validateDocument({ ...file, originalname: name });
    category = "files";
  } else {
    const detected = await fileTypeFromFile(file.path).catch(() => undefined);
    if (!detected || !["image/", "video/"].some((prefix) => detected.mime.startsWith(prefix))) {
      throw new CustomError("Unsupported or damaged attachment", 400);
    }
    const declared = file.mimetype.toLowerCase().split(";")[0].trim();
    const generic = ["application/octet-stream", "binary/octet-stream"];
    const detectedCategory = detected.mime.split("/")[0];
    if (declared && !generic.includes(declared) && !declared.startsWith(`${detectedCategory}/`)) {
      throw new CustomError("Attachment content does not match MIME type", 400);
    }
    mimeType = detected.mime;
    storedExtension = `.${detected.ext}`;
    category = detectedCategory === "image" ? "images" : "videos";
  }
  const hash = createHash("sha256");
  for await (const chunk of createReadStream(file.path)) hash.update(chunk);
  return { name, mimeType, category, size: file.size, digest: hash.digest("hex"),
    // Use a detected/supported extension rather than trusting an arbitrary filename.
    extension: storedExtension };
}
