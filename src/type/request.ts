import { Request } from "express";

export type RequestWithId = Request & {
  userId?: string;
  authIdentity?: "app" | "account";
  tokenExpiresAt?: number;
  credentialVersion?: number;
  sessionId?: string;
};
