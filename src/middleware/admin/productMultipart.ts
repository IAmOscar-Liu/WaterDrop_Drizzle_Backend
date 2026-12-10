import { NextFunction, Request, Response } from "express";
import { productValidation } from "./product";
import { ZodValidationError } from "../../lib/error";

export function validateProductMultipartKey(req: Request, res: Response, next: NextFunction) {
  const parsed = productValidation.multipartHeaders.safeParse(req.headers);
  if (!parsed.success) return next(new ZodValidationError(parsed.error.issues.map((issue) => ({
    field: `headers.${issue.path.join(".")}`, message: issue.message,
  }))));
  res.locals.productMultipartKey = parsed.data["idempotency-key"];
  next();
}
