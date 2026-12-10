import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { createHash } from "node:crypto";
import { fixtureToken } from "./accountSessionFixture";
import { findChatMessageRetry, sendSyncChatMessage, sendAdminSyncChatMessage, mutateChatMessage } from "../repository/chatroom";

export async function assertChatMultipart(baseUrl: string, roomId: string, inactiveId: string, userId: string, otherId: string) {
  for (const prefix of ["", "sync/"]) {
    const request = async (actor: string | undefined, room = roomId, payload: Record<string, unknown> = {}, bytes = "invalid PDF") => {
      const body = new FormData();
      body.set("payload", JSON.stringify({ senderType: "user", clientMessageId: randomUUID(), ...payload }));
      body.append("files", new Blob([bytes], { type: "application/pdf" }), "報價單.pdf");
      const response = await fetch(`${baseUrl}/api/chatroom/${prefix}message/${room}/attachments`, {
        method: "POST", body, headers: actor ? { authorization: `Bearer ${await fixtureToken({ id: actor })}` } : {},
      });
      return { status: response.status, body: await response.json() as any };
    };
    assert.equal((await request(undefined)).status, 401);
    assert.equal((await request(otherId)).status, 404);
    assert.equal((await request(userId, inactiveId)).status, 404);
    assert.equal((await request(userId)).status, 400);
    assert.equal((await request(userId, roomId, { clientMessageId: "not-uuid" })).status, 400);
    assert.equal((await request(userId, roomId, { senderType: "seller" })).status, 400);
  }
  // Real transactions exercise the internal fingerprint and concurrent retry path
  // independently of external R2; storage and multipart parsing are covered in
  // chatMultipart.test.ts with injected storage.
  const clientMessageId = randomUUID();
  const requestFingerprint = createHash("sha256").update(clientMessageId).digest("hex");
  const identity = { actor: { kind: "user" as const, id: userId }, chatRoomId: roomId, clientMessageId, requestFingerprint };
  assert.equal(await findChatMessageRetry(identity), null);
  const results = await Promise.all(["first", "second"].map((name) => sendSyncChatMessage({ ...identity, senderType: "user",
    content: "multipart test", attachments: [{ url: `https://storage.test/${name}.pdf`, name: "quote.pdf", mimeType: "application/pdf", size: 12 }] })));
  assert.equal(results[0].message.id, results[1].message.id);
  assert.equal(results.filter((result) => result.replayed).length, 1);
  assert.equal((await findChatMessageRetry(identity))!.id, results[0].message.id);
  await assert.rejects(findChatMessageRetry({ ...identity, requestFingerprint: "changed" }), (error: any) => error.code === "CLIENT_MESSAGE_ID_CONFLICT");
  await assert.rejects(findChatMessageRetry({ ...identity, actor: { kind: "user", id: otherId } }));
  await mutateChatMessage({ ...identity, messageId: results[0].message.id, remove: false, content: "edited multipart" });
  assert.equal((await findChatMessageRetry(identity))!.content, "edited multipart");
  await mutateChatMessage({ ...identity, messageId: results[0].message.id, remove: true });
  const deleted = await findChatMessageRetry(identity);
  assert.equal(deleted!.isDeleted, true);
  assert.deepEqual(deleted!.attachments, []);
  console.log("Multipart chat app routes and transactional retry checks passed");
}

export async function assertAdminChatMultipart(baseUrl: string, roomId: string, sellerId: string, otherSellerId: string, employeeId: string, adminId: string) {
  for (const prefix of ["", "sync/"]) {
    const send = async (actor: string | undefined, senderType?: string) => {
      const body = new FormData();
      body.set("payload", JSON.stringify({ clientMessageId: randomUUID(), ...(senderType ? { senderType } : {}) }));
      body.append("files", new Blob(["not a PDF"], { type: "application/pdf" }), "報價單.pdf");
      return fetch(`${baseUrl}/api/admin/chatroom/${prefix}message/${roomId}/attachments`, {
        method: "POST", body, headers: actor ? { authorization: `Bearer ${await fixtureToken({ id: actor })}` } : {},
      });
    };
    assert.equal((await send(undefined)).status, 401);
    assert.equal((await send(otherSellerId)).status, 404);
    assert.equal((await send(sellerId, "admin")).status, 403);
    assert.equal((await send(adminId, "user")).status, 400);
    for (const actor of [sellerId, employeeId, adminId]) assert.equal((await send(actor)).status, 400, "Authorized accounts reach file validation");
  }
  const id = randomUUID();
  for (const [accountId, expectedRole] of [[sellerId, "seller"], [employeeId, "seller"], [adminId, "admin"]] as const) {
    const identity = { actor: { kind: "account" as const, id: accountId }, chatRoomId: roomId, clientMessageId: id,
      requestFingerprint: createHash("sha256").update(accountId + id).digest("hex") };
    const results = await Promise.all([1, 2].map((i) => sendAdminSyncChatMessage({ ...identity,
      attachments: [{ url: `https://storage.test/${accountId}/${i}.pdf`, mimeType: "application/pdf", name: "report.pdf", size: 12 }] })));
    assert.equal(results[0].message.senderType, expectedRole);
    assert.equal(results[0].message.id, results[1].message.id);
    assert.equal(results.filter((result) => result.replayed).length, 1);
    assert.equal((await findChatMessageRetry(identity))!.id, results[0].message.id);
  }
  console.log("Admin multipart chat routes, author roles and concurrent retry tests passed");
}
