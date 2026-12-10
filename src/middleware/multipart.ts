import { NextFunction, Request, Response } from "express";
import multer from "multer";
import { createWriteStream } from "node:fs";
import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { randomUUID } from "node:crypto";
import { Transform } from "node:stream";
import { pipeline } from "node:stream/promises";
import { z } from "zod";
import { CustomError, ZodValidationError } from "../lib/error";

// Per-request storage accounts for all streams while writing to disk, rather
// than buffering the batch or waiting until 20 large files have been written.
export function createMultipartUpload(options: {
  schema: z.ZodTypeAny; maxFiles: number; fileBytes: number; totalBytes: number; payloadBytes: number; requestBytes?: number;
}) {
  return function multipartUpload(req: Request, res: Response, next: NextFunction) {
    if (!req.is("multipart/form-data")) return next(new CustomError("multipart/form-data is required", 415));
    const declaredBytes = Number(req.get("content-length"));
    if (options.requestBytes && declaredBytes > options.requestBytes) return next(new CustomError("Request exceeds 50 MiB", 413));
    let receivedBytes = 0;
    const countBytes = (chunk: Buffer) => { receivedBytes += chunk.length; };
    if (options.requestBytes) req.on("data", countBytes);
    let total = 0;
    const paths = new Set<string>();
    const cleanup = async () => {
      await Promise.all([...paths].map((local) => fs.unlink(local).catch((error: NodeJS.ErrnoException) => {
        if (error.code !== "ENOENT") console.error("Multipart temporary cleanup failed", error);
      })));
    };
    // A completed parser hands ownership to the service; this also covers bad
    // payloads and validation responses before the service runs.
    res.once("finish", () => { void cleanup(); });
    res.once("close", () => { void cleanup(); });
    const upload = multer({
      limits: { files: options.maxFiles, fileSize: options.fileBytes, fields: 1,
        fieldSize: options.payloadBytes, parts: options.maxFiles + 2 },
      storage: {
        _handleFile(_request, file, callback) {
          const local = path.join(os.tmpdir(), `waterdrop-upload-${randomUUID()}`);
          paths.add(local);
          let size = 0;
          const counter = new Transform({ transform(chunk, _encoding, done) {
            total += chunk.length;
            size += chunk.length;
            done(total > options.totalBytes || (options.requestBytes !== undefined && receivedBytes > options.requestBytes) ? new CustomError("Combined upload size exceeded", 413) : null, chunk);
          } });
          pipeline(file.stream, counter, createWriteStream(local, { flags: "wx" }))
            .then(() => callback(null, { path: local, size }))
            .catch(async (error) => { await fs.unlink(local).catch(() => {}); callback(error); });
        },
        _removeFile(_request, file, callback) {
          fs.unlink(file.path).then(() => callback(null)).catch((error: NodeJS.ErrnoException) => callback(error.code === "ENOENT" ? null : error));
        },
      },
    }).array("files", options.maxFiles);
    upload(req, res, (error: unknown) => {
      req.removeListener("data", countBytes);
      if (!error && options.requestBytes && receivedBytes > options.requestBytes) error = new CustomError("Request exceeds 50 MiB", 413);
      if (error) {
        void cleanup();
        if (error instanceof multer.MulterError) {
          const tooLarge = ["LIMIT_FILE_SIZE", "LIMIT_FIELD_VALUE"].includes(error.code);
          return next(new CustomError(tooLarge ? "Upload is too large" : "Invalid multipart upload or file count", tooLarge ? 413 : 400));
        }
        return next(error);
      }
      if (!Array.isArray(req.files) || !req.files.length) return next(new CustomError("At least one attachment is required", 400));
      const body = z.object({ payload: z.string() }).strict().safeParse(req.body);
      if (!body.success) return next(new CustomError("A single JSON payload field is required", 400));
      let value: unknown;
      try { value = JSON.parse(body.data.payload); }
      catch { return next(new CustomError("payload must contain valid JSON", 400)); }
      const parsed = options.schema.safeParse(value);
      if (!parsed.success) return next(new ZodValidationError(parsed.error.issues.map((issue) => ({ field: `payload.${issue.path.join(".")}`, message: issue.message }))));
      req.body = parsed.data;
      next();
    });
  };
}
