import { eq, inArray } from "drizzle-orm";
import * as schema from "../db/schema";
import db from "../lib/initDB";
import type { ChatTx } from "./chatroomSync";
import type { ChatroomActor } from "./chatroom";

// Only full messages receive ownership. Quotes and partial read patches do not.
function isMessage(value: Record<string, unknown>): value is Record<string, unknown> & { id: string } {
  return typeof value.id === "string" && typeof value.chatRoomId === "string" && typeof value.senderType === "string";
}

// Shared journals/caches contain no viewer-specific ownership. Project a copy
// at delivery, using one batch query for REST pages or an entire SSE batch.
export async function personalizeChatMessages<T>(reader: typeof db | ChatTx, payload: T, actor: ChatroomActor): Promise<T> {
  const ids = new Set<string>();
  function visit(value: unknown) {
    if (Array.isArray(value)) { value.forEach(visit); return; }
    if (!value || typeof value !== "object" || value instanceof Date) return;
    const object = value as Record<string, unknown>;
    if (isMessage(object)) ids.add(object.id);
    Object.values(object).forEach(visit);
  }
  visit(payload);
  if (!ids.size) return payload;
  const rows = await reader.select({ id: schema.chatMessageTable.id,
    senderIdentity: schema.chatMessageTable.senderIdentity, senderType: schema.chatMessageTable.senderType,
    userId: schema.chatRoomTable.userId }).from(schema.chatMessageTable)
    .innerJoin(schema.chatRoomTable, eq(schema.chatMessageTable.chatRoomId, schema.chatRoomTable.id))
    .where(inArray(schema.chatMessageTable.id, [...ids]));
  const owned = new Set(rows.filter((row) => row.senderIdentity === `${actor.kind}:${actor.id}` ||
    (!row.senderIdentity && actor.kind === "user" && row.senderType === "user" && row.userId === actor.id))
    .map((row) => row.id));
  function project(value: unknown): unknown {
    if (Array.isArray(value)) return value.map(project);
    if (!value || typeof value !== "object" || value instanceof Date) return value;
    const object = value as Record<string, unknown>;
    return { ...Object.fromEntries(Object.entries(object).map(([key, item]) => [key, project(item)])),
      ...(isMessage(object) ? { isOwn: owned.has(object.id) } : {}) };
  }
  return project(payload) as T;
}
