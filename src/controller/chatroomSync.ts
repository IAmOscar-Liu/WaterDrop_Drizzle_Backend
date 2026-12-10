import { Response } from "express";
import { sendChatJsonResponse } from "./chatResponse";
import chatroomSyncService from "../services/chatroomSync";
import { startChatroomStream } from "../services/chatroomStream";
import { RequestWithId } from "../type/request";

class ChatroomSyncController {
  async events(req: RequestWithId, res: Response) {
    await startChatroomStream(res, req.userId ?? "", req.tokenExpiresAt, req.get("Last-Event-ID"));
  }

  async around(req: RequestWithId, res: Response) {
    return sendChatJsonResponse(req, res, await chatroomSyncService.around({ actor: { kind: "user", id: req.userId ?? "" }, chatRoomId: String(req.params.chatRoomId), messageId: String(req.params.messageId), limit: Number(req.query.limit) }));
  }

  async history(req: RequestWithId, res: Response) {
    const { page, limit, before, after, startAt, endAt } = req.query;
    return sendChatJsonResponse(req, res, await chatroomSyncService.history({
      actor: { kind: "user", id: req.userId ?? "" },
      chatRoomId: String(req.params.chatRoomId),
      page: page ? Number(page) : undefined,
      limit: limit ? Number(limit) : undefined,
      before: before ? String(before) : undefined,
      after: after ? String(after) : undefined,
      startAt: startAt ? new Date(String(startAt)) : undefined,
      endAt: endAt ? new Date(String(endAt)) : undefined,
    }));
  }

  async list(req: RequestWithId, res: Response) {
    const { page, limit, snapshot, listSnapshot } = req.query;
    return sendChatJsonResponse(req, res, await chatroomSyncService.list({
      userId: req.userId ?? "",
      page: page ? Number(page) : undefined,
      limit: limit ? Number(limit) : undefined,
      snapshot: snapshot === "true",
      listSnapshot: listSnapshot ? String(listSnapshot) : undefined,
    }));
  }

  async send(req: RequestWithId, res: Response) {
    const { senderType, content, attachments, clientMessageId, replyToMessageId } = req.body;
    return sendChatJsonResponse(req, res, await chatroomSyncService.send({
      actor: { kind: "user", id: req.userId ?? "" },
      chatRoomId: String(req.params.chatRoomId),
      senderType, content, attachments, clientMessageId, replyToMessageId,
    }));
  }

  async read(req: RequestWithId, res: Response) {
    return sendChatJsonResponse(req, res, await chatroomSyncService.read(String(req.params.chatRoomId), req.userId ?? ""));
  }
}

export default new ChatroomSyncController();
