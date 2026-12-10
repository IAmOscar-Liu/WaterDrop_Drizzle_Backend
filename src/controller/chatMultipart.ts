import { Response } from "express";
import { RequestWithId } from "../type/request";
import { sendChatJsonResponse } from "./chatResponse";
import service from "../services/chatMultipart";

export default async function sendAttachments(req: RequestWithId, res: Response) {
  const { senderType, content, clientMessageId, replyToMessageId } = req.body;
  return sendChatJsonResponse(req, res, await service.send({ senderType, content, clientMessageId, replyToMessageId,
    userId: req.userId ?? "", chatRoomId: String(req.params.chatRoomId), files: req.files as Express.Multer.File[] }));
}

export async function sendAdminAttachments(req: RequestWithId, res: Response) {
  const { senderType, content, clientMessageId, replyToMessageId } = req.body;
  return sendChatJsonResponse(req, res, await service.send({ senderType, content, clientMessageId, replyToMessageId,
    actorKind: "account", userId: req.userId ?? "", chatRoomId: String(req.params.chatRoomId), files: req.files as Express.Multer.File[] }));
}
