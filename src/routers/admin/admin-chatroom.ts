import { sendAdminAttachments } from "../../controller/chatMultipart";
import { createMultipartUpload } from "../../middleware/multipart";
import messageMutationController from "../../controller/chatMessageMutation";
import adminChatroomSyncRouter from "./admin-chatroom-sync";
import { Router } from "express";
import ChatroomController from "../../controller/chatroom";
import isAuth from "../../middleware/isAuth";
import validateZod from "../../middleware/validateZod";
import { adminValidation } from "../../middleware/admin";

const router = Router();
router.post("/message/:chatRoomId/attachments", isAuth, validateZod({ params: adminValidation.chatroom.messageParams }), createMultipartUpload({ schema: adminValidation.chatroom.multipartSendBody, maxFiles: 20, fileBytes: 50 * 1024 * 1024, totalBytes: 50 * 1024 * 1024, payloadBytes: 64 * 1024 }), sendAdminAttachments);
router.patch("/message/:chatRoomId/:messageId", isAuth, validateZod({ params: adminValidation.chatroom.mutation.params, body: adminValidation.chatroom.mutation.editBody }), messageMutationController.edit);
router.delete("/message/:chatRoomId/:messageId", isAuth, validateZod({ params: adminValidation.chatroom.mutation.params, body: adminValidation.chatroom.mutation.deleteBody }), messageMutationController.remove);

router.use(adminChatroomSyncRouter);
/**
 * @swagger
 * tags:
 *   name: Chatroom
 *   description: Chatroom management for administrators. The first successful payment automatically posts an admin-type system reminder in each virtual-product or seller-home-delivery order/variant room, creating the room when needed. ECPay CVS items are excluded. Reminders appear in existing history and app/admin message.created and chatroom.updated events; payment retries do not duplicate them.
 *
 * components:
 *   schemas:
 *     ChatMessage:
 *       type: object
 *       required: [isOwn]
 *       properties:
 *         isOwn:
 *           type: boolean
 *           readOnly: true
 *           description: True only when this message was authored by the currently authenticated account. Seller and employee accounts sharing a room are distinct authors. Unknown legacy account authors and automated messages return false. Personalized in all message responses, lastMessage and SSE delivery/replay; not stored in shared events. Ownership remains true after deletion/expiry; also check isDeleted and the server mutation window before showing actions.
 *         isDeleted:
 *           type: boolean
 *           description: True for a soft-deleted message. Show 此訊息已刪除 and hide text, attachments, copy/reply/edit/delete actions.
 *         isEdited:
 *           type: boolean
 *           description: True when editedAt is set. Show 已修改 for non-deleted messages.
 *         editedAt:
 *           type: string
 *           format: date-time
 *           nullable: true
 *         deletedAt:
 *           type: string
 *           format: date-time
 *           nullable: true
 *           description: Soft deletion timestamp. Stored text, attachment rows and reply references remain; public responses redact them.
 *         mutationWindowMinutes:
 *           type: integer
 *           minimum: 0
 *           nullable: true
 *           description: Server CHAT_MESSAGE_MUTATION_WINDOW_MINUTES value. Null means unlimited; zero disables changes. Use this value in clients rather than an independent setting.
 *         mutationExpiresAt:
 *           type: string
 *           format: date-time
 *           nullable: true
 *           description: >-
 *             createdAt plus the configured window (local: 15 minutes); null for unlimited or deleted messages. Edits never extend this deadline.
 *         updatedAt:
 *           type: string
 *           format: date-time
 *           description: Last send/edit/delete timestamp. Read receipts preserve it. The configured mutation window starts at createdAt; updating a message does not extend it.
 *         id:
 *           type: string
 *           format: uuid
 *         chatRoomId:
 *           type: string
 *         senderType:
 *           type: string
 *           enum: [user, admin, seller]
 *         content:
 *           type: string
 *           nullable: true
 *         replyToMessageId:
 *           type: string
 *           format: uuid
 *           nullable: true
 *         replyTo:
 *           $ref: '#/components/schemas/ChatReplyQuote'
 *         isRead:
 *           type: boolean
 *         createdAt:
 *           type: string
 *           format: date-time
 *         attachments:
 *           type: array
 *           description: Images, videos or documents. Documents retain their original name, canonical MIME type and size in bytes; their public URLs use files/chat/<chatRoomId>/. For new files use the multipart message attachments endpoint.
 *           items:
 *             type: object
 *             properties:
 *               id:
 *                 type: string
 *                 format: uuid
 *               name:
 *                 type: string
 *                 nullable: true
 *               createdAt:
 *                 type: string
 *                 format: date-time
 *               updatedAt:
 *                 type: string
 *                 format: date-time
 *               size:
 *                 type: number
 *                 nullable: true
 *               chatMessageId:
 *                 type: string
 *                 format: uuid
 *               url:
 *                 type: string
 *                 example: "https://pub-your-bucket.r2.dev/images/uuid.jpg"
 *               mimeType:
 *                 type: string
 *                 nullable: true
 *                 example: "image/jpeg"
 *
 *     User:
 *       type: object
 *       properties:
 *         id:
 *           type: string
 *           format: uuid
 *         name:
 *           type: string
 *           nullable: true
 *         createdAt:
 *           type: string
 *           format: date-time
 *         updatedAt:
 *           type: string
 *           format: date-time
 *         email:
 *           type: string
 *           format: email
 *         oauthProvider:
 *           type: string
 *           enum: [google, apple, github, facebook, line, password, other]
 *         oauthId:
 *           type: string
 *         coins:
 *           type: integer
 *         referralCode:
 *           type: string
 *         phone:
 *           type: string
 *           nullable: true
 *         address:
 *           type: string
 *           nullable: true
 *         avatar_url:
 *           type: string
 *           nullable: true
 *         groupId:
 *           type: string
 *           nullable: true
 *         timezone:
 *           type: string
 *           nullable: true
 *
 *     ChatRoom:
 *       type: object
 *       properties:
 *         id:
 *           type: string
 *           format: uuid
 *         productId:
 *           type: string
 *           format: uuid
 *           nullable: true
 *         productVariantId:
 *           type: string
 *           format: uuid
 *           nullable: true
 *           description: Required for product-specific chat rooms. Null for general customer support rooms.
 *         orderId:
 *           type: string
 *           format: uuid
 *           nullable: true
 *           description: Null in chat read responses when no order is associated or the checkout failed. Internal audit references may be retained.
 *         userId:
 *           type: string
 *           format: uuid
 *         accountId:
 *           type: string
 *           format: uuid
 *           nullable: true
 *         status:
 *           type: string
 *           enum: [active, inactive]
 *         createdAt:
 *           type: string
 *           format: date-time
 *         updatedAt:
 *           type: string
 *           format: date-time
 *
 *     AdminChatRoomListItem:
 *       allOf:
 *         - $ref: '#/components/schemas/ChatRoom'
 *         - type: object
 *           properties:
 *             user:
 *               type: object
 *               properties:
 *                 id:
 *                   type: string
 *                   format: uuid
 *                 name:
 *                   type: string
 *                 email:
 *                   type: string
 *                   format: email
 *             product:
 *               type: object
 *               nullable: true
 *               description: Null when accountId is null. These rooms are for general customer support instead of a specific product, and only admin accounts receive them because they can support customers directly.
 *               properties:
 *                 id:
 *                   type: string
 *                   format: uuid
 *                 name:
 *                   type: string
 *                 images:
 *                   type: array
 *                   items:
 *                     type: string
 *                   nullable: true
 *                 variantName:
 *                   type: string
 *                   nullable: true
 *                   description: Display name for the selected variant, derived from variant.name or option values.
 *                 variantImage:
 *                   type: string
 *                   nullable: true
 *                   description: Current first image of the selected variant.
 *             totalUnread:
 *               type: integer
 *             lastMessage:
 *               $ref: '#/components/schemas/ChatMessage'
 *             order:
 *               type: object
 *               nullable: true
 *               description: Failed checkouts return null, even when historical delivery data exists. Pending/processing and paid orders retain their normal summaries.
 *               properties:
 *                 id:
 *                   type: string
 *                 orderStatus:
 *                   type: string
 *                   enum: [pending, payment-processing, paid, expired, canceled]
 *                 merchantTradeNo:
 *                   type: string
 *                 totalAmount:
 *                   type: integer
 *                 discountCoin:
 *                   type: integer
 *                 delivery:
 *                   type: object
 *                   properties:
 *                     id:
 *                       type: string
 *                       format: uuid
 *                     merchantTradeNo:
 *                       type: string
 *                       nullable: true
 *                     LogisticsType:
 *                       type: string
 *                       enum: [CVS, home_delivery, virtual]
 *                     LogisticsSubType:
 *                       type: string
 *                     status:
 *                       type: string
 *                       enum: [pending, shipped, delivered, returned, cancelled]
 *                     RtnCode:
 *                       type: string
 *                     RtnMsg:
 *                       type: string
 *
 *     ListChatRoomsResponse:
 *       type: object
 *       properties:
 *         rooms:
 *           type: array
 *           items:
 *             $ref: '#/components/schemas/AdminChatRoomListItem'
 *         total:
 *           type: integer
 *         page:
 *           type: integer
 *         limit:
 *           type: integer
 *         totalPages:
 *           type: integer
 *
 *     PaginatedChatMessages:
 *       type: object
 *       properties:
 *         messages:
 *           type: array
 *           items:
 *             $ref: '#/components/schemas/ChatMessage'
 *         total:
 *           type: integer
 *         page:
 *           type: integer
 *         limit:
 *           type: integer
 *         totalPages:
 *           type: integer
 *
 *   responses:
 *     UnauthorizedError:
 *       description: Access token is missing or invalid.
 *       content:
 *         application/json:
 *           schema:
 *             type: object
 *             properties:
 *               success:
 *                 type: boolean
 *                 example: false
 *               message:
 *                 type: string
 *                 example: Unauthorized
 */

/**
 * @swagger
 * /api/admin/chatroom/list:
 *   get:
 *     summary: List chat rooms
 *     tags: [Chatroom]
 *     security:
 *       - bearerAuth: []
 *     parameters:
 *       - in: query
 *         name: productId
 *         schema:
 *           type: string
 *           format: uuid
 *         required: false
 *         description: Optional product ID to filter chat rooms by.
 *       - in: query
 *         name: productVariantId
 *         schema:
 *           type: string
 *           format: uuid
 *         required: false
 *         description: Optional product variant ID to filter product-specific chat rooms by.
 *       - in: query
 *         name: supportOnly
 *         schema:
 *           type: boolean
 *           default: false
 *         required: false
 *         description: When true, only returns general customer support chat rooms where accountId, productId, and productVariantId are null.
 *       - in: query
 *         name: status
 *         schema:
 *           type: string
 *           enum: [active, inactive]
 *         required: false
 *         description: Optional status to filter chat rooms by.
 *       - in: query
 *         name: page
 *         schema:
 *           type: integer
 *           default: 1
 *         required: false
 *         description: Page number for pagination.
 *       - in: query
 *         name: limit
 *         schema:
 *           type: integer
 *           default: 20
 *         required: false
 *         description: Number of items per page.
 *     responses:
 *       200:
 *         description: Platform admins can list all rooms; sellers and seller employees are scoped to their seller. A paginated list of chat rooms. General support rooms have accountId, productId, and productVariantId all null; product-specific rooms include both productId and productVariantId.
 *         content:
 *           application/json:
 *             schema:
 *               type: object
 *               properties:
 *                 success:
 *                   type: boolean
 *                 data:
 *                   $ref: '#/components/schemas/ListChatRoomsResponse'
 *       401:
 *         $ref: '#/components/responses/UnauthorizedError'
 */
router.get(
  "/list",
  isAuth,
  validateZod({ query: adminValidation.chatroom.listQuery }),
  ChatroomController.listAdminChatRooms,
);

/**
 * @swagger
 * /api/admin/chatroom/history/{chatRoomId}:
 *   get:
 *     summary: Get chat history for a specific room
 *     description: Requires an active room within the authenticated account scope. Platform admins can access all rooms; sellers and seller employees can access only their seller rooms. Unauthorized rooms return 404.
 *     tags: [Chatroom]
 *     security:
 *       - bearerAuth: []
 *     parameters:
 *       - in: path
 *         name: chatRoomId
 *         schema:
 *           type: string
 *         required: true
 *         description: The ID of the chat room.
 *       - in: query
 *         name: page
 *         schema:
 *           type: integer
 *           default: 1
 *         description: Page number for pagination.
 *       - in: query
 *         name: limit
 *         schema:
 *           type: integer
 *           default: 20
 *         description: Number of messages per page.
 *       - in: query
 *         name: startAt
 *         schema:
 *           type: string
 *           format: date-time
 *         description: Optional start date (ISO 8601 format) to filter chat messages.
 *       - in: query
 *         name: endAt
 *         schema:
 *           type: string
 *           format: date-time
 *         description: Optional end date (ISO 8601 format) to filter chat message.
 *     responses:
 *       200:
 *         description: A paginated list of chat messages.
 *         content:
 *           application/json:
 *             schema:
 *               type: object
 *               properties:
 *                 success:
 *                   type: boolean
 *                 data:
 *                   $ref: '#/components/schemas/PaginatedChatMessages'
 *       401:
 *         $ref: '#/components/responses/UnauthorizedError'
 *       403:
 *         description: Account scope is unavailable or the supplied sender/reader role does not match the authenticated account.
 *       404:
 *         description: Chat room does not exist, is inactive, or is outside the authenticated account scope.
 */
router.get(
  "/history/:chatRoomId",
  isAuth,
  validateZod({
    params: adminValidation.chatroom.historyParams,
    query: adminValidation.chatroom.historyQuery,
  }),
  ChatroomController.getChatHistory,
);

/**
 * @swagger
 * /api/admin/chatroom/message/{chatRoomId}:
 *   post:
 *     summary: Send a message as an admin
 *     description: Requires an active room within the authenticated account scope. Platform admins use senderType admin; sellers and seller employees use seller. A mismatched role returns 403; an inaccessible room returns 404. After saving, attempts FCM push to the room owner's registered devices. Product rooms use the product name as the notification title; rooms without a product use 水滴客服. Push is best-effort and does not change the saved message response.
 *     tags: [Chatroom]
 *     security:
 *       - bearerAuth: []
 *     parameters:
 *       - in: path
 *         name: chatRoomId
 *         schema:
 *           type: string
 *         required: true
 *         description: The ID of the chat room to send a message to.
 *     requestBody:
 *       required: true
 *       content:
 *         application/json:
 *           schema:
 *             type: object
 *             required:
 *               - senderType
 *             properties:
 *               senderType:
 *                 type: string
 *                 enum: [admin, seller]
 *                 description: Must match the authenticated account role; seller employees use seller.
 *               content:
 *                 type: string
 *                 nullable: true
 *                 description: The text content of the message. Required if attachments is empty.
 *               replyToMessageId:
 *                 type: string
 *                 format: uuid
 *                 nullable: true
 *                 description: Optional saved original message in this same room. Only a reference is accepted; replyTo summaries are server-generated.
 *               attachments:
 *                 type: array
 *                 nullable: true
 *                 description: Images, videos or documents. Required if content is empty. Use the multipart message attachments endpoint for new files; JSON accepts existing public URLs with original name, canonical MIME type and byte size.
 *                 items:
 *                   type: object
 *                   required: [url]
 *                   properties:
 *                     url:
 *                       type: string
 *                       example: "https://pub-your-bucket.r2.dev/images/uuid.jpg"
 *                     mimeType:
 *                       type: string
 *                       example: "image/jpeg"
 *                     name:
 *                       type: string
 *                     size:
 *                       type: number
 *     responses:
 *       '200':
 *         description: Message sent successfully.
 *         content:
 *           application/json:
 *             schema:
 *               type: object
 *               properties:
 *                 success:
 *                   type: boolean
 *                 data:
 *                   $ref: '#/components/schemas/ChatMessage'
 *       400:
 *         description: Invalid input (e.g., empty message).
 *       401:
 *         $ref: '#/components/responses/UnauthorizedError'
 *       403:
 *         description: Account scope is unavailable or the supplied sender/reader role does not match the authenticated account.
 *       404:
 *         description: Chat room does not exist, is inactive, or is outside the authenticated account scope.
 */
router.post(
  "/message/:chatRoomId",
  isAuth,
  validateZod({
    params: adminValidation.chatroom.messageParams,
    body: adminValidation.chatroom.sendMessageBody,
  }),
  ChatroomController.sendMessage,
);

/**
 * @swagger
 * /api/admin/chatroom/message/{chatRoomId}/read:
 *   put:
 *     summary: Mark messages in a room as read
 *     description: Requires an active room within the authenticated account scope. Platform admins use readerType admin; sellers and seller employees use seller. Marks unread messages from other sender roles as read, preserving existing behavior. A mismatched role returns 403; an inaccessible room returns 404.
 *     tags: [Chatroom]
 *     security:
 *       - bearerAuth: []
 *     parameters:
 *       - in: path
 *         name: chatRoomId
 *         schema:
 *           type: string
 *         required: true
 *         description: The ID of the chat room.
 *     requestBody:
 *       required: true
 *       content:
 *         application/json:
 *           schema:
 *             type: object
 *             required:
 *               - readerType
 *             properties:
 *               readerType:
 *                 type: string
 *                 enum: [admin, seller]
 *                 description: Must match the authenticated account role; seller employees use seller.
 *     responses:
 *       200:
 *         description: Messages marked as read successfully.
 *         content:
 *           application/json:
 *             schema:
 *               type: object
 *               properties:
 *                 success:
 *                   type: boolean
 *                 data:
 *                   type: array
 *                   items:
 *                     $ref: '#/components/schemas/ChatMessage'
 *       401:
 *         $ref: '#/components/responses/UnauthorizedError'
 *       403:
 *         description: Account scope is unavailable or the supplied sender/reader role does not match the authenticated account.
 *       404:
 *         description: Chat room does not exist, is inactive, or is outside the authenticated account scope.
 */
router.put(
  "/message/:chatRoomId/read",
  isAuth,
  validateZod({
    params: adminValidation.chatroom.messageParams,
    body: adminValidation.chatroom.readBody,
  }),
  ChatroomController.markMessagesAsRead,
);

export default router;
