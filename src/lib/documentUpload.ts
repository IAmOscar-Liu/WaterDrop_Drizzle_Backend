import { fileTypeFromFile } from "file-type";
import fs from "node:fs/promises";
import path from "node:path";
import { CustomError } from "./error";

export const MAX_DOCUMENT_BYTES = 50 * 1024 * 1024;
export const DOCUMENT_MIME_TYPES: Record<string, string> = {
  ".pdf": "application/pdf",
  ".txt": "text/plain",
  ".xls": "application/vnd.ms-excel",
  ".xlsx": "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
  ".doc": "application/msword",
  ".docx": "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
};

export function documentFilename(original: string) {
  // Multipart filenames from mobile/browser clients may be decoded as Latin-1 by Busboy.
  let name = original;
  if ([...name].every((c) => c.charCodeAt(0) <= 255)) {
    try { name = new TextDecoder("utf-8", { fatal: true }).decode(Buffer.from(name, "latin1")); }
    catch { /* Already a Latin-1 filename. */ }
  }
  return Array.from(name.split(/[\\/]/).pop()!.replace(/[\x00-\x1f\x7f]/g, "_")).slice(-200).join("");
}

export function documentDisposition(name: string) {
  const filename = documentFilename(name);
  const fallback = filename.replace(/[^\x20-\x7e]|["\\]/g, "_");
  const encoded = encodeURIComponent(filename).replace(/['()*]/g, (c) => `%${c.charCodeAt(0).toString(16).toUpperCase()}`);
  return `attachment; filename="${fallback}"; filename*=UTF-8''${encoded}`;
}

export async function validateDocument(file: Express.Multer.File) {
  if (!file.size || file.size > MAX_DOCUMENT_BYTES) {
    throw new CustomError("Document must be between 1 byte and 50 MiB", file.size ? 413 : 400);
  }
  const extension = path.extname(file.originalname).toLowerCase();
  const mimeType = DOCUMENT_MIME_TYPES[extension];
  if (!mimeType) throw new CustomError("Allowed documents: pdf, txt, xls, xlsx, doc, docx", 400);
  const declared = file.mimetype.toLowerCase().split(";")[0].trim();
  const generic = ["application/octet-stream", "binary/octet-stream", "application/zip", "application/x-zip-compressed"];
  if (declared && declared !== mimeType && !generic.includes(declared)) {
    throw new CustomError("Document MIME type does not match its extension", 400);
  }
  if (extension === ".txt") {
    const bytes = await fs.readFile(file.path);
    try {
      const text = new TextDecoder("utf-8", { fatal: true }).decode(bytes);
      if (/[\x00-\x08\x0b\x0c\x0e-\x1f]/.test(text)) throw new Error("Binary text");
    } catch { throw new CustomError("TXT documents must contain UTF-8 plain text", 400); }
  } else {
    let detected;
    try { detected = await fileTypeFromFile(file.path); }
    catch { throw new CustomError("Invalid or damaged document", 400); }
    if (extension === ".doc" || extension === ".xls") {
      // Legacy Office files share the Compound File Binary signature.
      const bytes = await fs.readFile(file.path);
      const stream = extension === ".doc" ? ["WordDocument"] : ["Workbook", "Book"];
      if (detected?.ext !== "cfb" || !stream.some((name) => bytes.includes(Buffer.from(name, "utf16le")))) {
        throw new CustomError("Document content does not match its extension", 400);
      }
    } else if (detected?.ext !== extension.slice(1)) {
      throw new CustomError("Document content does not match its extension", 400);
    }
  }
  return mimeType;
}
