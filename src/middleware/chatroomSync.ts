import { z } from "zod";
import { chatMessageMutationValidation } from "./chatMessageMutation";
import {
  dateRangeQuery,
  jsonObject,
  nonEmptyString,
  nonNegativeNumber,
  paginationQuery,
  uuid,
} from "./admin/common";

const userMessageSender = z.enum(["user"]);

const attachment = z.object({
  url: nonEmptyString,
  mimeType: z.string().optional().nullable(),
  name: z.string().optional().nullable(),
  size: nonNegativeNumber.optional().nullable(),
});

export const chatroomSyncValidation = {
  mutation: chatMessageMutationValidation,
  createBody: z
    .object({
      accountId: uuid.optional().nullable(),
      productId: uuid.optional().nullable(),
      productVariantId: uuid.optional().nullable(),
      orderId: uuid.optional().nullable(),
    })
    .refine(
      (value) => !value.productId || Boolean(value.productVariantId),
      "productVariantId is required when productId is provided",
    )
    .refine(
      (value) => Boolean(value.productId) || !value.productVariantId,
      "productId is required when productVariantId is provided",
    ),
  chatRoomIdParams: z.object({
    chatRoomId: uuid,
  }),
  aroundParams: z.object({ chatRoomId: uuid, messageId: uuid }),
  aroundQuery: z.object({ limit: z.coerce.number().int().min(1).max(50).default(20) }).strict(),
  historyQuery: z.object({ page: z.coerce.number().int().min(1).optional(), limit: z.coerce.number().int().min(1).optional(), before: z.string().min(1).max(2048).optional(), after: z.string().min(1).max(2048).optional() }).merge(dateRangeQuery),
  listQuery: paginationQuery.extend({
    snapshot: z.enum(["true", "false"]).optional(),
    listSnapshot: z.string().min(1).max(2048).optional(),
  }).refine((value) => !(value.snapshot === "true" && value.listSnapshot), "snapshot and listSnapshot cannot be combined"),
  sendMessageBody: z
    .object({
      senderType: userMessageSender,
      content: z.string().nullable().optional(),
      replyToMessageId: uuid.nullable().optional(),
      replyTo: z.never().optional(),
      clientMessageId: uuid.optional(),
      attachments: z.array(attachment).optional().nullable(),
      metadata: jsonObject.optional().nullable(),
    })
    .refine(
      (value) =>
        Boolean(value.content && value.content.trim()) ||
        Boolean(value.attachments?.length),
      "content or attachments is required",
    ),
  readBody: z.object({
    readerType: userMessageSender,
  }),
};
