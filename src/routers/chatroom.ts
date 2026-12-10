import sendAttachments from "../controller/chatMultipart";
import { uploadChatAttachments } from "../middleware/chatMultipart";
import messageMutationController from "../controller/chatMessageMutation";
import { Router } from "express";
import ChatroomSyncController from "../controller/chatroomSync";
import chatroomSyncRouter from "./chatroomSync";
import ChatroomController from "../controller/chatroom";
import isAuth from "../middleware/isAuth";
import { chatroomValidation } from "../middleware/chatroom";
import validateZod from "../middleware/validateZod";

const router = Router();
router.post("/message/:chatRoomId/attachments", isAuth, validateZod({ params: chatroomValidation.chatRoomIdParams }), uploadChatAttachments, sendAttachments);
router.patch("/message/:chatRoomId/:messageId", isAuth, validateZod({ params: chatroomValidation.mutation.params, body: chatroomValidation.mutation.editBody }), messageMutationController.edit);
router.delete("/message/:chatRoomId/:messageId", isAuth, validateZod({ params: chatroomValidation.mutation.params, body: chatroomValidation.mutation.deleteBody }), messageMutationController.remove);


router.get("/events", isAuth, ChatroomSyncController.events);
router.use("/sync", chatroomSyncRouter);

/**
 * @swagger
 * tags:
 *   name: Chatroom
 *   description: User chatroom APIs
 *
 * components:
 *   schemas:
 *     ChatRoom:
 *       type: object
 *       properties:
 *         id:
 *           type: string
 *           format: uuid
 *         userId:
 *           type: string
 *           format: uuid
 *         accountId:
 *           type: string
 *           format: uuid
 *           nullable: true
 *         productId:
 *           type: string
 *           format: uuid
 *           nullable: true
 *         productVariantId:
 *           type: string
 *           format: uuid
 *           nullable: true
 *           description: Required for product-specific chat rooms. Null for general support rooms.
 *         orderId:
 *           type: string
 *           format: uuid
 *           nullable: true
 *         status:
 *           type: string
 *           enum: [active, inactive]
 *         product:
 *           type: object
 *           nullable: true
 *           description: Compact product summary for chatroom list display.
 *           properties:
 *             id:
 *               type: string
 *               format: uuid
 *             name:
 *               type: string
 *             images:
 *               type: array
 *               items:
 *                 type: string
 *               nullable: true
 *             variantName:
 *               type: string
 *               nullable: true
 *               description: Display name for the selected variant, derived from variant.name or option values.
 *             variantImage:
 *               type: string
 *               nullable: true
 *               description: Current first image of the selected variant.
 *         createdAt:
 *           type: string
 *           format: date-time
 *         updatedAt:
 *           type: string
 *           format: date-time
 *
 *     ChatMessage:
 *       type: object
 *       properties:
 *         id:
 *           type: string
 *           format: uuid
 *         chatRoomId:
 *           type: string
 *           format: uuid
 *         senderType:
 *           type: string
 *           enum: [user, admin, seller]
 *         content:
 *           type: string
 *           nullable: true
 *         isRead:
 *           type: boolean
 *         attachments:
 *           type: array
 *           description: Images, videos or documents uploaded with /api/file/document/upload. Document attachment objects contain url, name, mimeType and size in bytes.
 *           items:
 *             type: object
 *             properties:
 *               url: { type: string, format: uri }
 *               name: { type: string, nullable: true }
 *               mimeType: { type: string, nullable: true }
 *               size: { type: number, minimum: 0, nullable: true }
 *         createdAt:
 *           type: string
 *           format: date-time
 *
 *     ListUserChatRoomsResponse:
 *       type: object
 *       properties:
 *         rooms:
 *           type: array
 *           items:
 *             allOf:
 *               - $ref: '#/components/schemas/ChatRoom'
 *               - type: object
 *                 properties:
 *                   totalUnread:
 *                     type: integer
 *                   lastMessage:
 *                     $ref: '#/components/schemas/ChatMessage'
 *                     nullable: true
 *                   order:
 *                     type: object
 *                     nullable: true
 *         total:
 *           type: integer
 *         page:
 *           type: integer
 *         limit:
 *           type: integer
 *         totalPages:
 *           type: integer
 */

/**
 * @swagger
 * /api/chatroom/list:
 *   get:
 *     tags: [Chatroom]
 *     summary: List current user's active chat rooms
 *     security:
 *       - bearerAuth: []
 *     parameters:
 *       - in: query
 *         name: page
 *         schema:
 *           type: integer
 *           default: 1
 *       - in: query
 *         name: limit
 *         schema:
 *           type: integer
 *           default: 20
 *     responses:
 *       '200':
 *         description: A paginated list of active chat rooms with messages.
 */
router.get(
  "/list",
  isAuth,
  validateZod({ query: chatroomValidation.listQuery }),
  ChatroomController.listChatRooms,
);

/**
 * @swagger
 * /api/chatroom/create:
 *   post:
 *     tags: [Chatroom]
 *     summary: Find or create a chat room
 *     description: Product-specific rooms require productId and productVariantId. General support rooms omit both.
 *     security:
 *       - bearerAuth: []
 *     requestBody:
 *       required: true
 *       content:
 *         application/json:
 *           schema:
 *             type: object
 *             properties:
 *               accountId:
 *                 type: string
 *                 format: uuid
 *                 nullable: true
 *               productId:
 *                 type: string
 *                 format: uuid
 *                 nullable: true
 *               productVariantId:
 *                 type: string
 *                 format: uuid
 *                 nullable: true
 *               orderId:
 *                 type: string
 *                 format: uuid
 *                 nullable: true
 *     responses:
 *       '200':
 *         description: Existing or newly created chat room.
 */
router.post(
  "/create",
  isAuth,
  validateZod({ body: chatroomValidation.createBody }),
  ChatroomController.findOrCreateChatRoom,
);

router.get(
  "/:chatRoomId",
  isAuth,
  validateZod({ params: chatroomValidation.chatRoomIdParams }),
  ChatroomController.getChatRoomById,
);
router.get(
  "/history/:chatRoomId",
  isAuth,
  validateZod({
    params: chatroomValidation.chatRoomIdParams,
    query: chatroomValidation.historyQuery,
  }),
  ChatroomController.getChatHistory,
);
router.post(
  "/message/:chatRoomId",
  isAuth,
  validateZod({
    params: chatroomValidation.chatRoomIdParams,
    body: chatroomValidation.sendMessageBody,
  }),
  ChatroomController.sendMessage,
);
router.put(
  "/message/:chatRoomId/read",
  isAuth,
  validateZod({
    params: chatroomValidation.chatRoomIdParams,
    body: chatroomValidation.readBody,
  }),
  ChatroomController.markMessagesAsRead,
);

export default router;
