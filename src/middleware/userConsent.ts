import { NextFunction, Response } from "express";
import { z } from "zod";
import { CustomError } from "../lib/error";
import { assertCurrentConsent } from "../repository/userConsent";
import { RequestWithId } from "../type/request";

export const acceptConsentBody = z.object({
  versionId: z.uuid(), documentSha256: z.string().regex(/^[a-f0-9]{64}$/), agreed: z.literal(true),
}).strict();

const exempt = new Set([
  "GET /api/auth/profile", "DELETE /api/auth/device-token",
  "GET /api/user-consent/status", "POST /api/user-consent/accept",
  "GET /api/system/info", "GET /api/system/customer-support", "GET /api/system/bank-list",
]);
export async function checkAppConsent(req: RequestWithId) {
  if (req.authIdentity !== "app") return;
  const pathname = req.originalUrl.split("?")[0].replace(/\/+$/, "").toLowerCase();
  if (exempt.has(`${req.method} ${pathname}`)) return;
  await assertCurrentConsent(req.userId!);
}
export function requireAppUser(req: RequestWithId, _: Response, next: NextFunction) {
  if (req.authIdentity !== "app") return next(new CustomError("App user required", 403, "APP_USER_REQUIRED"));
  next();
}
