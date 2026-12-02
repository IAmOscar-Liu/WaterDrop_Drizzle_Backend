import { NextFunction, Request, Response } from "express";
import multer from "multer";
import { z } from "zod";
import { MAX_CONSENT_BYTES } from "../../lib/consentStorage";
import { CustomError } from "../../lib/error";

const revision = z.number().int().nonnegative();
export const userConsentValidation = {
  uploadBody: z.object({ version: z.string().trim().min(1).max(80).regex(/^[A-Za-z0-9._-]+$/), title: z.string().trim().min(1).max(200) }).strict(),
  idParams: z.object({ id: z.uuid() }).strict(),
  listQuery: z.object({ page: z.coerce.number().int().min(1).default(1), limit: z.coerce.number().int().min(1).max(100).default(20), status: z.enum(["draft", "published"]).optional() }).strict(),
  publishBody: z.object({ expectedPolicyRevision: revision }).strict(),
  enforcementBody: z.object({ enabled: z.boolean(), expectedPolicyRevision: revision }).strict(),
};
const upload = multer({ storage: multer.memoryStorage(), limits: { fileSize: MAX_CONSENT_BYTES, files: 1, fields: 2, fieldSize: 1024 },
  fileFilter: (_, file, callback) => {
    if (!/\.html$/i.test(file.originalname)) return callback(new CustomError("Upload an HTML file", 400));
    callback(null, true);
  },
}).single("file");
export function uploadConsentHtml(req: Request, res: Response, next: NextFunction) {
  upload(req, res, (error: unknown) => {
    if (error instanceof multer.MulterError) return next(new CustomError("Invalid HTML upload", error.code === "LIMIT_FILE_SIZE" ? 413 : 400));
    if (error) return next(error);
    if (!req.file) return next(new CustomError("HTML file is required", 400));
    next();
  });
}
