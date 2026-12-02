import assert from "node:assert/strict";
import { randomUUID, createHash } from "node:crypto";
import { eq } from "drizzle-orm";
import db from "../lib/initDB";
import * as schema from "../db/schema";

type Request = (
  path: string,
  id?: string,
  method?: string,
  body?: unknown,
) => Promise<{ status: number; body: any }>;
export async function assertChatReplies(
  request: Request,
  roomId: string,
  otherRoomId: string,
  userId: string,
  sellerId: string,
  employeeId: string,
  adminId: string,
) {
  const app = `/api/chatroom/sync`,
    admin = `/api/admin/chatroom/sync`;
  const good = async (
    path: string,
    actor = userId,
    method = "GET",
    body?: unknown,
  ) => {
    const response = await request(path, actor, method, body);
    assert.equal(response.status, 200, JSON.stringify(response.body));
    return response.body.data;
  };
  const rows = await db
    .insert(schema.chatMessageTable)
    .values(
      Array.from({ length: 80 }, (_, i) => ({
        chatRoomId: roomId,
        senderType: "seller" as const,
        content: i === 35 ? "原文\n" + "😀".repeat(210) : `history-${i}`,
        createdAt: new Date(Date.UTC(2020, 0, 1, 0, 0, Math.floor(i / 3))),
      })),
    )
    .returning();
  const target = rows[35];
  await db
    .insert(schema.chatMessageAttachmentTable)
    .values({
      chatMessageId: target.id,
      url: "https://example.test/image.png",
      mimeType: "image/png",
    });
  const [other] = await db
    .insert(schema.chatMessageTable)
    .values({ chatRoomId: otherRoomId, senderType: "user", content: "private" })
    .returning();
  const body = {
    senderType: "user",
    content: "回覆\n第二行",
    replyToMessageId: target.id,
    clientMessageId: randomUUID(),
  };
  const sent = await good(`${app}/message/${roomId}`, userId, "POST", body);
  assert.equal(sent.replyToMessageId, target.id);
  assert.equal(sent.content, body.content);
  assert.equal(sent.replyTo.id, target.id);
  assert.equal(Array.from(sent.replyTo.contentPreview).length, 200);
  assert.equal(sent.replyTo.attachmentKind, "image");
  assert.equal(sent.replyTo.attachmentCount, 1);
  assert.ok(!("senderIdentity" in sent) && !("replyTo" in sent.replyTo));
  const eventsBefore = await db
    .select()
    .from(schema.chatFeedEventTable)
    .where(eq(schema.chatFeedEventTable.chatRoomId, roomId));
  assert.equal(
    (
      await good(`${app}/message/${roomId}`, userId, "POST", {
        ...body,
        replyToMessageId: target.id.toUpperCase(),
      })
    ).id,
    sent.id,
  );
  assert.equal(
    (
      await db
        .select()
        .from(schema.chatFeedEventTable)
        .where(eq(schema.chatFeedEventTable.chatRoomId, roomId))
    ).length,
    eventsBefore.length,
  );
  assert.equal(
    (
      await request(`${app}/message/${roomId}`, userId, "POST", {
        ...body,
        replyToMessageId: rows[3].id,
      })
    ).status,
    409,
  );
  for (const invalid of [randomUUID(), other.id]) {
    const response = await request(`${app}/message/${roomId}`, userId, "POST", {
      ...body,
      clientMessageId: randomUUID(),
      replyToMessageId: invalid,
    });
    assert.equal(response.status, 404);
    assert.equal(response.body.code, "CHAT_REPLY_TARGET_UNAVAILABLE");
  }
  assert.equal(
    (
      await request(`${app}/message/${roomId}`, userId, "POST", {
        ...body,
        replyTo: { contentPreview: "forged" },
      })
    ).status,
    400,
  );
  assert.equal(
    (
      await request(`${app}/message/${roomId}`, userId, "POST", {
        senderType: "user",
        replyToMessageId: target.id,
      })
    ).status,
    400,
  );
  for (const actor of [sellerId, employeeId, adminId]) {
    const result = await good(`${admin}/message/${roomId}`, actor, "POST", {
      content: "seller reply",
      replyToMessageId: sent.id,
      clientMessageId: randomUUID(),
    });
    assert.equal(result.replyTo.id, sent.id);
    assert.equal(result.replyTo.contentPreview, body.content);
  }
  const attachmentReply = await good(
    `${app}/message/${roomId}`,
    userId,
    "POST",
    {
      senderType: "user",
      content: null,
      attachments: [
        { url: "https://example.test/photo.png", mimeType: "image/png" },
      ],
      replyToMessageId: sent.id,
      clientMessageId: randomUUID(),
    },
  );
  assert.equal(attachmentReply.replyTo.id, sent.id);
  const attachmentTargetReply = await good(
    `${app}/message/${roomId}`,
    userId,
    "POST",
    {
      senderType: "user",
      content: "針對圖片",
      replyToMessageId: attachmentReply.id,
      clientMessageId: randomUUID(),
    },
  );
  assert.equal(attachmentTargetReply.replyTo.contentPreview, "");
  assert.equal(attachmentTargetReply.replyTo.attachmentKind, "image");
  const history = await good(`${app}/history/${roomId}`);
  assert.ok(!history.messages.some((m: any) => m.id === target.id));
  assert.equal(
    history.messages.find((m: any) => m.id === sent.id).replyTo.id,
    target.id,
  );
  const legacy = await good(`/api/chatroom/history/${roomId}`);
  assert.equal(
    legacy.messages.find((m: any) => m.id === sent.id).replyTo.id,
    target.id,
  );
  const event = eventsBefore.find(
    (e) =>
      e.eventType === "message.created" &&
      (e.payload.message as any)?.id === sent.id,
  )!;
  assert.equal((event.payload.message as any).replyTo.id, target.id);
  const adminEvents = await db
    .select()
    .from(schema.adminChatFeedEventTable)
    .where(eq(schema.adminChatFeedEventTable.chatRoomId, roomId));
  assert.ok(
    adminEvents.some(
      (e) =>
        e.eventType === "message.created" &&
        (e.payload.message as any)?.replyTo?.id === target.id,
    ),
  );
  const dated = await good(`${app}/history/${roomId}?startAt=2020-01-01T00:00:00Z&limit=5`);
  assert.equal(dated.nextCursor, null);
  assert.equal(dated.olderCursor, null);
  assert.equal(dated.newerCursor, null);
  const around = await good(
    `${app}/history/${roomId}/around/${target.id}?limit=20`,
  );
  assert.equal(around.messages.length, 20);
  assert.ok(around.messages.some((m: any) => m.id === target.id));
  assert.ok(around.olderCursor && around.newerCursor);
  const older = await good(
    `${app}/history/${roomId}?before=${around.olderCursor}&limit=20`,
  );
  const newer = await good(
    `${app}/history/${roomId}?after=${around.newerCursor}&limit=20`,
  );
  const ids = [...older.messages, ...around.messages, ...newer.messages].map(
    (m: any) => m.id,
  );
  assert.equal(new Set(ids).size, ids.length);
  const ordered = (messages: any[]) =>
    messages.every(
      (m, i) =>
        i === 0 ||
        `${messages[i - 1].createdAt}:${messages[i - 1].id}` >
          `${m.createdAt}:${m.id}`,
    );
  assert.ok(
    ordered(older.messages) &&
      ordered(around.messages) &&
      ordered(newer.messages),
  );
  assert.equal(
    (
      await request(
        `${app}/history/${roomId}?before=${around.olderCursor}&after=${around.newerCursor}`,
        userId,
      )
    ).status,
    400,
  );
  assert.equal(
    (
      await request(
        `${app}/history/${otherRoomId}?after=${around.newerCursor}`,
        userId,
      )
    ).status,
    400,
  );
  assert.equal(
    (await request(`${app}/history/${roomId}/around/${other.id}`, userId))
      .status,
    404,
  );
  assert.equal(
    (await request(`${app}/history/${otherRoomId}/around/${target.id}`, userId))
      .status,
    404,
  );
  assert.equal(
    (await good(`${admin}/history/${roomId}/around/${target.id}`, sellerId))
      .targetMessageId,
    target.id,
  );
  assert.equal(
    (
      await request(
        `${admin}/history/${roomId}/around/${target.id}?limit=51`,
        sellerId,
      )
    ).status,
    400,
  );
  const oldId = randomUUID();
  const fingerprint = createHash("sha256")
    .update(JSON.stringify({ content: "old client", attachments: [] }))
    .digest("hex");
  const [old] = await db
    .insert(schema.chatMessageTable)
    .values({
      chatRoomId: roomId,
      senderType: "user",
      content: "old client",
      clientMessageId: oldId,
      senderIdentity: `user:${userId}`,
      requestFingerprint: fingerprint,
    })
    .returning();
  assert.equal(
    (
      await good(`${app}/message/${roomId}`, userId, "POST", {
        senderType: "user",
        content: "old client",
        clientMessageId: oldId,
        replyToMessageId: null,
      })
    ).id,
    old.id,
  );
  // Physical deletion never deletes subsequent replies or preserves a copied quote.
  await db
    .delete(schema.chatMessageTable)
    .where(eq(schema.chatMessageTable.id, target.id));
  const stored = await db.query.chatMessageTable.findFirst({
    where: eq(schema.chatMessageTable.id, sent.id),
  });
  assert.equal(stored!.replyToMessageId, null);
}
