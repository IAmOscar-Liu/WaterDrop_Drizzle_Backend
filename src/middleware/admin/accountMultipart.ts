import { RequestHandler } from "express";
import { z } from "zod";
import { createMultipartUpload } from "../multipart";

export function accountMultipart(schema: z.ZodTypeAny): RequestHandler {
  const parse = createMultipartUpload({ schema, maxFiles: 1, fileBytes: 10 * 1024 * 1024,
    totalBytes: 10 * 1024 * 1024, payloadBytes: 64 * 1024 });
  return (req, res, next) => req.is("multipart/form-data") ? parse(req, res, next) : next();
}
