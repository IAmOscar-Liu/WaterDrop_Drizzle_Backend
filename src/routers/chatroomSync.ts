import sendAttachments from "../controller/chatMultipart";
import { uploadChatAttachments } from "../middleware/chatMultipart";
import messageMutationController from "../controller/chatMessageMutation";
import { Router } from "express";
import ChatroomSyncController from "../controller/chatroomSync";
import isAuth from "../middleware/isAuth";
import { chatroomSyncValidation } from "../middleware/chatroomSync";
import validateZod from "../middleware/validateZod";

// App-only routes, mounted at /api/chatroom/sync. Never included in admin Swagger.
const router = Router();
router.use(isAuth);
/**
 * @swagger
 * /api/chatroom/sync/message/{chatRoomId}/attachments:
 *   post:
 *     tags: [Chatroom]
 *     summary: Send an app message and upload its attachments in one request
 *     description: >-
 *       App users only, in an active accessible room. Uploads up to 20 files with
 *       50 MiB combined file bytes and a 64 KiB JSON payload. Supports images,
 *       videos, PDF/TXT/XLS/XLSX/DOC/DOCX. The server chooses public R2 chat paths.
 *       clientMessageId is required and must be retained across retries; identical
 *       content/file bytes return the current saved message. Changed inputs return
 *       CLIENT_MESSAGE_ID_CONFLICT. Attachments preserve multipart file order.
 *       Optional replyToMessageId must reference a visible message in this room.
 *       Text-only messages continue using the existing JSON message endpoint.
 *     security:
 *       - bearerAuth: []
 *     parameters:
 *       - in: path
 *         name: chatRoomId
 *         required: true
 *         schema: { type: string, format: uuid }
 *     requestBody:
 *       required: true
 *       content:
 *         multipart/form-data:
 *           schema:
 *             type: object
 *             required: [payload, files]
 *             properties:
 *               payload:
 *                 type: string
 *                 description: JSON string with senderType=user, clientMessageId (UUID), optional nullable content (max 10000 characters) and replyToMessageId (UUID). No attachment URLs or client-provided reply snapshots.
 *                 example: '{"senderType":"user","clientMessageId":"c8c94b28-74b3-4e20-aad1-a67bf821dd07","content":null}'
 *               files:
 *                 type: array
 *                 minItems: 1
 *                 maxItems: 20
 *                 items: { type: string, format: binary }
 *     responses:
 *       '200':
 *         description: >-
 *           success=true and data=canonical message, including id, chatRoomId,
 *           senderType, content, clientMessageId, version, replyToMessageId,
 *           replyTo, attachments (id/url/name/mimeType/size), isRead, createdAt,
 *           updatedAt, editedAt, deletedAt, isEdited, isDeleted,
 *           mutationWindowMinutes and mutationExpiresAt. Same SSE events as JSON sends.
 *       '400':
 *         description: Malformed payload, unsupported/empty file, missing files or more than 20 files.
 *       '401':
 *         description: Authentication required.
 *       '404':
 *         description: Room or reply target unavailable.
 *       '409':
 *         description: CLIENT_MESSAGE_ID_CONFLICT.
 *       '413':
 *         description: Files exceed 50 MiB combined or payload exceeds 64 KiB.
 *       '415':
 *         description: multipart/form-data required.
 * /api/chatroom/message/{chatRoomId}/attachments:
 *   post:
 *     tags: [Chatroom]
 *     summary: Multipart attachment send for legacy app clients
 *     description: Same multipart request, limits, authorization, canonical response and retry contract as /api/chatroom/sync/message/{chatRoomId}/attachments. Existing legacy JSON sends remain unchanged.
 *     security:
 *       - bearerAuth: []
 *     parameters:
 *       - in: path
 *         name: chatRoomId
 *         required: true
 *         schema: { type: string, format: uuid }
 *     requestBody:
 *       required: true
 *       content:
 *         multipart/form-data:
 *           schema:
 *             type: object
 *             required: [payload, files]
 *             properties:
 *               payload: { type: string, description: 'JSON string containing senderType=user, clientMessageId, optional content and replyToMessageId.' }
 *               files:
 *                 type: array
 *                 minItems: 1
 *                 maxItems: 20
 *                 items: { type: string, format: binary }
 *     responses:
 *       '200':
 *         description: success=true and data=canonical saved message; see sync multipart endpoint.
 *       '400':
 *         description: Invalid payload or attachments.
 *       '401':
 *         description: Authentication required.
 *       '404':
 *         description: Room or reply target unavailable.
 *       '409':
 *         description: CLIENT_MESSAGE_ID_CONFLICT.
 *       '413':
 *         description: Upload exceeds limits.
 *       '415':
 *         description: multipart/form-data required.
 */
router.post("/message/:chatRoomId/attachments", validateZod({ params: chatroomSyncValidation.chatRoomIdParams }), uploadChatAttachments, sendAttachments);
router.patch("/message/:chatRoomId/:messageId", validateZod({ params: chatroomSyncValidation.mutation.params, body: chatroomSyncValidation.mutation.editBody }), messageMutationController.edit);
router.delete("/message/:chatRoomId/:messageId", validateZod({ params: chatroomSyncValidation.mutation.params, body: chatroomSyncValidation.mutation.deleteBody }), messageMutationController.remove);

router.get("/list", validateZod({ query: chatroomSyncValidation.listQuery }), ChatroomSyncController.list);
router.get("/history/:chatRoomId/around/:messageId", validateZod({ params: chatroomSyncValidation.aroundParams, query: chatroomSyncValidation.aroundQuery }), ChatroomSyncController.around);
router.get("/history/:chatRoomId", validateZod({ params: chatroomSyncValidation.chatRoomIdParams, query: chatroomSyncValidation.historyQuery }), ChatroomSyncController.history);
router.post("/message/:chatRoomId", validateZod({ params: chatroomSyncValidation.chatRoomIdParams, body: chatroomSyncValidation.sendMessageBody }), ChatroomSyncController.send);
router.put("/message/:chatRoomId/read", validateZod({ params: chatroomSyncValidation.chatRoomIdParams, body: chatroomSyncValidation.readBody }), ChatroomSyncController.read);
export default router;
