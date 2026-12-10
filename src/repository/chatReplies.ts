import { inArray } from "drizzle-orm";
import * as schema from "../db/schema";
import db from "../lib/initDB";
import type { ChatTx } from "./chatroomSync";
import { isDeletedChatMessage } from "../lib/chatMessageState";

export type ChatReplyQuote = {
  id: string;
  senderType: schema.ChatMessage["senderType"] | null;
  contentPreview: string;
  attachmentCount: number;
  attachmentKind: "image" | "video" | "file" | null;
  available: boolean;
  isDeleted?: boolean;
  version?: number;
};

export function chatMessageReplyQuote(target: Pick<schema.ChatMessage, "id" | "senderType" | "content" | "version" | "deletedAt"> & { attachments: { mimeType: string | null }[] }): ChatReplyQuote {
  if (isDeletedChatMessage(target)) return { id: target.id, senderType: null, contentPreview: "", attachmentCount: 0,
    attachmentKind: null, available: false, isDeleted: true, version: target.version };
  const mime = target.attachments[0]?.mimeType ?? "";
  return { id: target.id, senderType: target.senderType,
    contentPreview: Array.from(target.content ?? "").slice(0, 200).join(""),
    attachmentCount: target.attachments.length,
    attachmentKind: !target.attachments.length ? null : mime.startsWith("image/") ? "image" : mime.startsWith("video/") ? "video" : "file",
    available: true, isDeleted: false, version: target.version };
}

// One batch per result set, never recurse into the quoted message's own reply.
export async function attachReplyQuotes<T extends schema.ChatMessage>(
  reader: typeof db | ChatTx,
  messages: T[],
): Promise<(T & { replyTo: ChatReplyQuote | null })[]> {
  const ids = [
    ...new Set(
      messages.flatMap((m) => (m.replyToMessageId ? [m.replyToMessageId] : [])),
    ),
  ];
  const targets = ids.length
    ? await reader.query.chatMessageTable.findMany({
        where: inArray(schema.chatMessageTable.id, ids),
        with: { attachments: { columns: { mimeType: true } } },
      })
    : [];
  const byId = new Map(targets.map((m) => [m.id, m]));
  return messages.map((message) => {
    const id = message.replyToMessageId;
    if (!id) return { ...message, replyTo: null };
    const target = byId.get(id);
    if (!target || target.chatRoomId !== message.chatRoomId)
      return {
        ...message,
        replyTo: {
          id,
          senderType: null,
          contentPreview: "",
          attachmentCount: 0,
          attachmentKind: null,
          available: false,
          isDeleted: false,
        },
      };
    return {
      ...message,
      replyTo: chatMessageReplyQuote(target),
    };
  });
}
