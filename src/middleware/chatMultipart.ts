import { z } from "zod";
import { uuid } from "./admin/common";
import { MAX_CHAT_FILES, MAX_CHAT_PAYLOAD_BYTES, MAX_CHAT_UPLOAD_BYTES } from "../lib/chatMultipart";
import { createMultipartUpload } from "./multipart";

export const chatMultipartPayload = z.object({
  senderType: z.literal("user"),
  clientMessageId: uuid.transform((id) => id.toLowerCase()),
  content: z.string().max(10000).nullable().optional(),
  replyToMessageId: uuid.transform((id) => id.toLowerCase()).nullable().optional(),
}).strict();

export const uploadChatAttachments = createMultipartUpload({ schema: chatMultipartPayload,
  maxFiles: MAX_CHAT_FILES, fileBytes: MAX_CHAT_UPLOAD_BYTES, totalBytes: MAX_CHAT_UPLOAD_BYTES, payloadBytes: MAX_CHAT_PAYLOAD_BYTES });
