import { Response } from "express";
import { RequestWithId } from "../type/request";
import { sendJsonResponse } from "../lib/general";
import service from "../services/chatMultipart";

export default async function sendAttachments(req: RequestWithId, res: Response) {
  const { senderType, content, clientMessageId, replyToMessageId } = req.body;
  sendJsonResponse(res, await service.send({ senderType, content, clientMessageId, replyToMessageId,
    userId: req.userId ?? "", chatRoomId: String(req.params.chatRoomId), files: req.files as Express.Multer.File[] }));
}

export async function sendAdminAttachments(req: RequestWithId, res: Response) {
  const { senderType, content, clientMessageId, replyToMessageId } = req.body;
  sendJsonResponse(res, await service.send({ senderType, content, clientMessageId, replyToMessageId,
    actorKind: "account", userId: req.userId ?? "", chatRoomId: String(req.params.chatRoomId), files: req.files as Express.Multer.File[] }));
}
