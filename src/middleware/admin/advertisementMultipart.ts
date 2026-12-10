import { NextFunction, Request, Response } from "express";
import { advertisementValidation } from "./advertisement";
import { ZodValidationError } from "../../lib/error";

export function validateAdvertisementMultipartKey(req: Request, res: Response, next: NextFunction) {
  const parsed = advertisementValidation.multipartHeaders.safeParse(req.headers);
  if (!parsed.success) return next(new ZodValidationError(parsed.error.issues.map((issue) => ({
    field: `headers.${issue.path.join(".")}`, message: issue.message,
  }))));
  res.locals.advertisementMultipartKey = parsed.data["idempotency-key"];
  next();
}
