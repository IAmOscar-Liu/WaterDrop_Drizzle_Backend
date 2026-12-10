import { Response } from "express";
import { sendJsonResponse } from "../lib/general";
import { personalizeChatResponse } from "../services/chatMessageOwnership";
import type { RequestWithId } from "../type/request";
import type { ServiceResponse } from "../type/general";

export async function sendChatJsonResponse<T>(req: RequestWithId, res: Response, result: ServiceResponse<T>) {
  // These responses depend on the authenticated viewer, including shared seller rooms.
  res.setHeader("Cache-Control", "private, no-store");
  return sendJsonResponse(res, await personalizeChatResponse(result, {
    kind: req.originalUrl.startsWith("/api/admin/") ? "account" : "user", id: req.userId ?? "",
  }));
}
