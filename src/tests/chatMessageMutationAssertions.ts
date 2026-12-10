import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { eq, and, sql } from "drizzle-orm";
import * as schema from "../db/schema";
import db from "../lib/initDB";

type Request = (path: string, actor?: string, method?: string, body?: unknown) => Promise<{ status: number; body: any }>;

export async function assertChatMessageMutations(request: Request, roomId: string, otherRoomId: string,
  userId: string, otherUserId: string, sellerId: string, employeeId: string, adminId: string) {
  const previousWindow = process.env.CHAT_MESSAGE_MUTATION_WINDOW_MINUTES;
  process.env.CHAT_MESSAGE_MUTATION_WINDOW_MINUTES = "15";
  try {
  const app = "/api/chatroom/sync", admin = "/api/admin/chatroom/sync";
  const good = async (path: string, actor: string, method = "GET", body?: unknown) => {
    const result = await request(path, actor, method, body);
    assert.equal(result.status, 200, JSON.stringify(result.body));
    return result.body.data;
  };
  const clientMessageId = randomUUID();
  const originalSend = { content: "original mutable text", senderType: "user", clientMessageId };
  const original = await good(`${app}/message/${roomId}`, userId, "POST", originalSend);
  const path = `${app}/message/${roomId}/${original.id}`;
  assert.equal((await request(path, undefined, "PATCH", { content: "anonymous" })).status, 401);
  assert.equal((await request(path, sellerId, "PATCH", { content: "account token" })).status, 401);
  assert.equal((await request(path, otherUserId, "DELETE")).status, 404);
  assert.equal((await request(`${app}/message/${otherRoomId}/${original.id}`, userId, "DELETE")).status, 404);
  const denied = await request(`${admin}/message/${roomId}/${original.id}`, adminId, "PATCH", { content: "impersonation" });
  assert.equal(denied.status, 403);
  assert.equal(denied.body.code, "CHAT_MESSAGE_NOT_OWNER");
  assert.equal((await request(path, userId, "PATCH", { content: "forged", createdAt: new Date() })).status, 400);
  assert.equal((await request(path, userId, "PATCH", { content: " " })).status, 400);
  const quote = await good(`${admin}/message/${roomId}`, sellerId, "POST", { content: "quoted reply", replyToMessageId: original.id });
  const latest = await db.query.chatMessageTable.findFirst({ where: eq(schema.chatMessageTable.id, original.id) });
  const edited = await good(path, userId, "PATCH", { content: "edited text\n中文", expectedVersion: latest!.version });
  assert.equal(edited.content, "edited text\n中文");
  assert.equal(edited.createdAt, original.createdAt);
  assert.equal(edited.isDeleted, false);
  assert.equal(edited.isEdited, true);
  assert.equal(edited.editedAt, edited.updatedAt);
  assert.equal(edited.mutationWindowMinutes, 15);
  assert.equal(Date.parse(edited.mutationExpiresAt) - Date.parse(edited.createdAt), 900_000);
  assert.equal(latest!.updatedAt.toISOString(), original.updatedAt, "Read-on-send must not renew the window");
  assert.equal(edited.version, latest!.version + 1);
  const stale = await request(path, userId, "PATCH", { content: "stale", expectedVersion: latest!.version });
  assert.equal(stale.status, 409);
  assert.equal(stale.body.code, "CHAT_MESSAGE_VERSION_CONFLICT");
  const history = await good(`${app}/history/${roomId}`, userId);
  assert.equal(history.messages.find((m: any) => m.id === quote.id).replyTo.contentPreview, edited.content);
  const replay = await good(`${app}/message/${roomId}`, userId, "POST", originalSend);
  assert.equal(replay.id, original.id);
  assert.equal(replay.content, edited.content);

  const removed = await good(path, userId, "DELETE");
  assert.equal(removed.isDeleted, true);
  assert.equal(removed.content, null);
  assert.deepEqual(removed.attachments, []);
  assert.equal(removed.isRead, true);
  assert(removed.deletedAt);
  const storedDeleted = await db.query.chatMessageTable.findFirst({where: eq(schema.chatMessageTable.id, original.id)});
  assert.equal(storedDeleted!.content, edited.content, "Soft deletion retains stored text");
  assert(storedDeleted!.deletedAt);
  assert.equal((await good(path, userId, "DELETE")).id, original.id);
  assert.equal((await request(path, userId, "PATCH", { content: "resurrect" })).body.code, "CHAT_MESSAGE_DELETED");
  const deletedReplay = await good(`${app}/message/${roomId}`, userId, "POST", originalSend);
  assert.equal(deletedReplay.id, original.id);
  assert.equal(deletedReplay.isDeleted, true);
  assert.equal((await request(`${app}/message/${roomId}`, userId, "POST", { senderType: "user", content: "bad quote", replyToMessageId: original.id })).body.code, "CHAT_REPLY_TARGET_UNAVAILABLE");
  for (const prefix of [app, "/api/chatroom", admin, "/api/admin/chatroom"]) {
    const messages = (await good(`${prefix}/history/${roomId}`, prefix.includes("admin") ? adminId : userId)).messages;
    assert.equal(messages.find((m: any) => m.id === original.id).isDeleted, true);
    assert.equal(messages.find((m: any) => m.id === quote.id).replyTo.available, false);
    assert.equal(messages.find((m: any) => m.id === quote.id).replyTo.isDeleted, true);
  }
  for (const table of [schema.chatFeedEventTable, schema.adminChatFeedEventTable]) {
    const events = await db.select().from(table).where(eq(table.chatRoomId, roomId));
    const mutations = events.filter((event) => (event.payload.changedMessage as any)?.id === original.id);
    assert(mutations.length > 0, "Mutation must deliver a targeted message update");
    assert(mutations.every((event) => event.eventType === "chatroom.updated"));
    assert(!events.some((event) => event.eventType === "stream.reset"), "Normal message changes must not reset the chat");
    for (const event of events) {
      assert(!JSON.stringify(event.payload).includes("original mutable text"));
      assert(!JSON.stringify(event.payload).includes("edited text"));
    }
  }

  for (const minutes of [15, 16]) {
    const expired = await good(`${app}/message/${roomId}`, userId, "POST", { senderType: "user", content: "expired message" });
    await db.update(schema.chatMessageTable).set({ createdAt: sql`clock_timestamp() - ${minutes * 60_000} * interval '1 millisecond'`, updatedAt: new Date() }).where(eq(schema.chatMessageTable.id, expired.id));
    for (const method of ["PATCH", "DELETE"]) {
      const result = await request(`${app}/message/${roomId}/${expired.id}`, userId, method, method === "PATCH" ? { content: "too late" } : undefined);
      assert.equal(result.status, 403);
      assert.equal(result.body.code, "CHAT_MESSAGE_WINDOW_EXPIRED");
    }
  }
  const nearExpiry = await good(`${app}/message/${roomId}`, userId, "POST", { senderType: "user", content: "fourteen minutes old" });
  await db.update(schema.chatMessageTable).set({ createdAt: sql`clock_timestamp() - ${14 * 60_000} * interval '1 millisecond'`, updatedAt: new Date() }).where(eq(schema.chatMessageTable.id, nearExpiry.id));
  const renewed = await good(`${app}/message/${roomId}/${nearExpiry.id}`, userId, "PATCH", { content: "edited at fourteen minutes" });
  const before = renewed.createdAt;
  assert.equal(Date.parse(renewed.mutationExpiresAt) - Date.parse(renewed.createdAt), 900_000);
  await good(`${admin}/message/${roomId}/read`, sellerId, "PUT", {readerType: "seller"});
  assert.equal((await db.query.chatMessageTable.findFirst({where: eq(schema.chatMessageTable.id, nearExpiry.id)}))!.updatedAt.toISOString(), renewed.updatedAt);
  const renewedAgain = await good(`${app}/message/${roomId}/${nearExpiry.id}`, userId, "PATCH", {content: "another fixed-window update"});
  assert.equal(renewedAgain.mutationExpiresAt, renewed.mutationExpiresAt, "Edits must never extend the send-time deadline");
  assert.equal((await db.query.chatMessageTable.findFirst({ where: eq(schema.chatMessageTable.id, nearExpiry.id) }))!.createdAt.toISOString(), before);
  await db.update(schema.chatMessageTable).set({createdAt: sql`clock_timestamp() - ${15 * 60_000} * interval '1 millisecond'`, updatedAt: new Date()}).where(eq(schema.chatMessageTable.id, nearExpiry.id));
  assert.equal((await request(`${app}/message/${roomId}/${nearExpiry.id}`, userId, "PATCH", {content: "recent edit cannot revive expired send"})).body.code, "CHAT_MESSAGE_WINDOW_EXPIRED");

  const race = await good(`${app}/message/${roomId}`, userId, "POST", { senderType: "user", content: "concurrent original" });
  const changes = await Promise.all(["first update", "second update"].map((content) =>
    request(`${app}/message/${roomId}/${race.id}`, userId, "PATCH", { content, expectedVersion: race.version })));
  assert.deepEqual(changes.map((result) => result.status).sort(), [200, 409]);

  for (const [actor, role] of [[sellerId, "seller"], [employeeId, "seller"], [adminId, "admin"]] as const) {
    const sent = await good(`${admin}/message/${roomId}`, actor, "POST", { content: "own account message", senderType: role });
    const other = actor === sellerId ? employeeId : sellerId;
    assert.equal((await request(`${admin}/message/${roomId}/${sent.id}`, other, "DELETE")).body.code, "CHAT_MESSAGE_NOT_OWNER");
    const caption = await good(`${admin}/message/${roomId}/${sent.id}`, actor, "PATCH", { content: "own edited message" });
    assert.equal(caption.content, "own edited message");
    await good(`${admin}/message/${roomId}/${sent.id}`, actor, "DELETE");
  }
  for (const prefix of ["/api/chatroom", "/api/admin/chatroom"]) {
    const actor = prefix.includes("admin") ? sellerId : userId;
    const sent = await good(`${prefix}/message/${roomId}`, actor, "POST", {
      senderType: prefix.includes("admin") ? "seller" : "user", content: "caption", attachments: [{ url: "https://example.test/test.pdf", mimeType: "application/pdf", name: "test.pdf" }],
    });
    const captionless = await good(`${prefix}/message/${roomId}/${sent.id}`, actor, "PATCH", { content: null });
    assert.equal(captionless.isDeleted, false);
    assert.equal(captionless.attachments.length, 1);
    await good(`${prefix}/message/${roomId}/${sent.id}`, actor, "DELETE");
    const attachments = await db.select().from(schema.chatMessageAttachmentTable).where(eq(schema.chatMessageAttachmentTable.chatMessageId, sent.id));
    assert.equal(attachments.length, 1, "Soft deletion retains stored attachment rows");
    const kept = await db.query.chatMessageTable.findFirst({where: eq(schema.chatMessageTable.id, sent.id)});
    assert(kept!.deletedAt);
  }
  const [legacy] = await db.insert(schema.chatMessageTable).values({ chatRoomId: roomId, senderType: "user", content: "old user without identity" }).returning();
  await good(`${app}/message/${roomId}/${legacy.id}`, userId, "PATCH", { content: "owner inferred safely" });
  const [system] = await db.insert(schema.chatMessageTable).values({ chatRoomId: roomId, senderType: "admin", content: "automated reminder", senderIdentity: "system:admin" }).returning();
  assert.equal((await request(`${admin}/message/${roomId}/${system.id}`, adminId, "DELETE")).body.code, "CHAT_MESSAGE_NOT_OWNER");
  const [originalRow] = await db.select().from(schema.chatMessageTable).where(and(eq(schema.chatMessageTable.id, original.id), eq(schema.chatMessageTable.clientMessageId, clientMessageId)));
  assert(originalRow.requestFingerprint);
  const configurable = await good(`${app}/message/${roomId}`, userId, "POST", {senderType: "user", content: "configurable window"});
  await db.update(schema.chatMessageTable).set({createdAt: sql`clock_timestamp() - ${90_000} * interval '1 millisecond'`, updatedAt: new Date()}).where(eq(schema.chatMessageTable.id, configurable.id));
  process.env.CHAT_MESSAGE_MUTATION_WINDOW_MINUTES = "1";
  assert.equal((await request(`${app}/message/${roomId}/${configurable.id}`, userId, "PATCH", {content:"expired under one minute"})).body.code, "CHAT_MESSAGE_WINDOW_EXPIRED");
  for (const unlimited of [undefined, ""]) {
    if (unlimited === undefined) delete process.env.CHAT_MESSAGE_MUTATION_WINDOW_MINUTES;
    else process.env.CHAT_MESSAGE_MUTATION_WINDOW_MINUTES = unlimited;
    await db.update(schema.chatMessageTable).set({createdAt: sql`clock_timestamp() - ${24 * 60 * 60_000} * interval '1 millisecond'`, updatedAt: new Date()}).where(eq(schema.chatMessageTable.id, configurable.id));
    const unlimitedResult = await good(`${app}/message/${roomId}/${configurable.id}`, userId, "PATCH", {content: "unlimited update"});
    assert.equal(unlimitedResult.mutationWindowMinutes, null);
    assert.equal(unlimitedResult.mutationExpiresAt, null);
  }
  process.env.CHAT_MESSAGE_MUTATION_WINDOW_MINUTES = "0";
  assert.equal((await request(`${app}/message/${roomId}/${configurable.id}`, userId, "DELETE")).body.code, "CHAT_MESSAGE_WINDOW_EXPIRED");
  console.log("Chat message soft deletion, fixed send-time configurable expiry, read timestamps, retry and replay tests passed");
  } finally {
    if (previousWindow === undefined) delete process.env.CHAT_MESSAGE_MUTATION_WINDOW_MINUTES;
    else process.env.CHAT_MESSAGE_MUTATION_WINDOW_MINUTES = previousWindow;
  }
}
