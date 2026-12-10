import { NextFunction, Request, Response } from "express";
import multer from "multer";
import fs from "node:fs/promises";
import path from "node:path";
import { z } from "zod";
import { DOCUMENT_MIME_TYPES, MAX_DOCUMENT_BYTES } from "../lib/documentUpload";
import { CustomError } from "../lib/error";

export const documentUploadBody = z.object({
  path: z.string().regex(/^(chat|product)\/[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}$/,
    "path must be chat/<UUID> or product/<UUID>"),
}).strict();

const upload = multer({
  dest: "./uploads/",
  limits: { fileSize: MAX_DOCUMENT_BYTES, files: 1, fields: 1, fieldSize: 128 },
  fileFilter: (_, file, callback) => {
    if (!DOCUMENT_MIME_TYPES[path.extname(file.originalname).toLowerCase()]) {
      return callback(new CustomError("Allowed documents: pdf, txt, xls, xlsx, doc, docx", 400));
    }
    callback(null, true);
  },
}).single("file");

export function uploadDocument(req: Request, res: Response, next: NextFunction) {
  upload(req, res, (error: unknown) => {
    // Also clean files when downstream Zod/auth/business validation fails.
    const cleanup = () => {
      if (req.file?.path) void fs.unlink(req.file.path).catch((cause: NodeJS.ErrnoException) => {
        if (cause.code !== "ENOENT") console.error("Document cleanup failed", cause);
      });
    };
    res.once("finish", cleanup);
    res.once("close", cleanup);
    if (error instanceof multer.MulterError) {
      return next(new CustomError(error.code === "LIMIT_FILE_SIZE" ? "Document exceeds 50 MiB" : "Invalid document upload",
        error.code === "LIMIT_FILE_SIZE" ? 413 : 400));
    }
    if (error) return next(error);
    if (!req.file) return next(new CustomError("No file provided", 400));
    next();
  });
}
