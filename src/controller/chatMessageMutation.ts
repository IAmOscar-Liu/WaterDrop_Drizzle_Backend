import { Response } from "express";
import { sendChatJsonResponse } from "./chatResponse";
import { changeChatMessage } from "../services/chatMessageMutation";
import { RequestWithId } from "../type/request";

async function mutate(req: RequestWithId, res: Response, remove: boolean) {
  if (!req.originalUrl.startsWith("/api/admin/") && req.authIdentity === "account") {
    return sendChatJsonResponse(req, res, { success: false, statusCode: 401, message: "App authentication required" });
  }
  return sendChatJsonResponse(req, res, await changeChatMessage({
    actor: { kind: req.authIdentity === "account" ? "account" : "user", id: req.userId ?? "" },
    chatRoomId: String(req.params.chatRoomId), messageId: String(req.params.messageId),
    remove, content: req.body?.content, expectedVersion: req.body?.expectedVersion,
  }));
}

export default {
  edit: (req: RequestWithId, res: Response) => mutate(req, res, false),
  remove: (req: RequestWithId, res: Response) => mutate(req, res, true),
};
