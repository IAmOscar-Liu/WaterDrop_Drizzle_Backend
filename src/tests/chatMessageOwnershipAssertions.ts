import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { eq } from "drizzle-orm";
import db from "../lib/initDB";
import * as schema from "../db/schema";
import { adminChatPrincipal, openAdminChatFeed, readAdminChatFeed } from "../repository/adminChatroomSync";
import { openChatFeed, readChatFeed } from "../repository/chatroomSync";

type Request = (path: string, id?: string, method?: string, body?: unknown) => Promise<{ status: number; body: any }>;
export async function assertChatMessageOwnership(request: Request, roomId: string, userId: string,
  sellerId: string, employeeId: string, adminId: string) {
  const admin = "/api/admin/chatroom", app = "/api/chatroom";
  const good = async (path: string, id: string, method = "GET", body?: unknown) => {
    const response = await request(path, id, method, body);
    assert.equal(response.status, 200, JSON.stringify(response.body));
    return response.body.data;
  };
  const principals = await Promise.all([sellerId, employeeId, adminId].map(adminChatPrincipal));
  const checkpoints = await Promise.all(principals.map((p) => openAdminChatFeed(p)));
  const appCheckpoint = await openChatFeed(userId);
  const sent: { id: string; actor: string }[] = [];
  for (const actor of [sellerId, employeeId, adminId]) {
    const message = await good(`${admin}/sync/message/${roomId}`, actor, "POST", {
      content: "ownership test", clientMessageId: randomUUID(),
    });
    assert.equal(message.isOwn, true);
    assert.equal(message.senderIdentity, undefined);
    sent.push({ id: message.id, actor });
  }
  const userMessage = await good(`${app}/sync/message/${roomId}`, userId, "POST", {
    senderType: "user", content: "app ownership", clientMessageId: randomUUID(),
  });
  assert.equal(userMessage.isOwn, true);
  sent.push({ id: userMessage.id, actor: userId });
  // Old account authors are unknown; old app messages belong to the room's one user.
  const legacy = await db.insert(schema.chatMessageTable).values([
    { chatRoomId: roomId, senderType: "seller", content: "unknown legacy seller" },
    { chatRoomId: roomId, senderType: "user", content: "legacy app user" },
    { chatRoomId: roomId, senderType: "user", senderIdentity: "system:user", content: "automated message" },
  ]).returning();
  for (const actor of [sellerId, employeeId, adminId, userId]) {
    const prefix = actor === userId ? app : admin;
    for (const sync of ["", "/sync"]) {
      const history = await good(`${prefix}${sync}/history/${roomId}?limit=100`, actor);
      for (const expected of sent) {
        const message = history.messages.find((m: any) => m.id === expected.id);
        assert(message);
        assert.equal(message.isOwn, expected.actor === actor);
        assert.equal(message.senderIdentity, undefined);
      }
      for (const [index, old] of legacy.entries()) {
        assert.equal(history.messages.find((m: any) => m.id === old.id).isOwn, index === 1 && actor === userId);
      }
    }
    const around = await good(`${prefix}/sync/history/${roomId}/around/${sent[0].id}`, actor);
    assert.equal(around.messages.find((m: any) => m.id === sent[0].id).isOwn, actor === sellerId);
    const list = await good(`${prefix}/sync/list`, actor);
    const room = list.rooms.find((r: any) => r.id === roomId);
    assert(room?.lastMessage);
    const expectedLast = sent.find((m) => m.id === room.lastMessage.id)?.actor === actor ||
      (room.lastMessage.id === legacy[1].id && actor === userId);
    assert.equal(room.lastMessage.isOwn, expectedLast);
  }
  const edited = await good(`${admin}/sync/message/${roomId}/${sent[0].id}`, sellerId, "PATCH", { content: "edited ownership" });
  assert.equal(edited.isOwn, true);
  assert.equal((await request(`${admin}/sync/message/${roomId}/${sent[0].id}`, employeeId, "DELETE")).status, 403);
  const removed = await good(`${admin}/sync/message/${roomId}/${sent[0].id}`, sellerId, "DELETE");
  assert.equal(removed.isOwn, true, "Ownership remains true on deleted messages; deletion controls are separately disabled");
  for (const [index, actor] of [sellerId, employeeId, adminId].entries()) {
    const events: Awaited<ReturnType<typeof readAdminChatFeed>> = [];
    let sequence = checkpoints[index].sequence;
    while (true) {
      const batch = await readAdminChatFeed(principals[index], sequence);
      events.push(...batch);
      if (!batch.length) break;
      sequence = batch[batch.length - 1].sequence;
    }
    for (const expected of sent) {
      const message = events.find((e) => e.eventType === "message.created" && (e.payload as any).message.id === expected.id);
      assert(message);
      assert.equal((message.payload as any).message.isOwn, expected.actor === actor);
    }
    const changed = events.filter((e) => (e.payload as any).changedMessage?.id === sent[0].id);
    assert(changed.length >= 2);
    assert(changed.every((e) => (e.payload as any).changedMessage.isOwn === (actor === sellerId)));
    for (const event of events) {
      const last = (event.payload as any).room?.lastMessage;
      const expected = sent.find((m) => m.id === last?.id);
      if (expected) assert.equal(last.isOwn, expected.actor === actor);
    }
  }
  const appEvents = await readChatFeed(userId, appCheckpoint.sequence);
  assert.equal((appEvents.find((e) => (e.payload as any).message?.id === userMessage.id)!.payload as any).message.isOwn, true);
  assert.equal((appEvents.find((e) => (e.payload as any).message?.id === sent[0].id)!.payload as any).message.isOwn, false);
  const stored = await db.select({ payload: schema.adminChatFeedEventTable.payload }).from(schema.adminChatFeedEventTable)
    .where(eq(schema.adminChatFeedEventTable.chatRoomId, roomId));
  assert(stored.every((e) => !JSON.stringify(e.payload).includes('"isOwn"')), "Shared journals must not store recipient ownership");
  console.log("Chat ownership: per-account REST, shared-room SSE/replay, app fallback, legacy authors and deleted messages passed");
}
