import assert from "node:assert/strict";
import { assertDocumentUploadAccess } from "../repository/file";
import { fixtureToken } from "./accountSessionFixture";

export async function assertChatDocuments(baseUrl: string, roomId: string, inactiveRoomId: string, productId: string,
  userId: string, otherUserId: string, sellerId: string, otherSellerId: string, employeeId: string, adminId: string) {
  const chat = `chat/${roomId}`, product = `product/${productId}`;
  for (const id of [sellerId, employeeId, adminId]) {
    await assertDocumentUploadAccess(chat, { kind: "account", id });
    await assertDocumentUploadAccess(product, { kind: "account", id });
  }
  await assertDocumentUploadAccess(chat, { kind: "user", id: userId });
  for (const [directory, actor] of [
    [chat, { kind: "user", id: otherUserId }], [chat, { kind: "account", id: otherSellerId }],
    [product, { kind: "account", id: otherSellerId }], [product, { kind: "user", id: userId }],
    [`chat/${inactiveRoomId}`, { kind: "account", id: adminId }],
  ] as const) await assert.rejects(assertDocumentUploadAccess(directory, actor));

  const upload = async (directory: string, id: string | undefined, admin: boolean, bytes = "%PDF-1.4\n%%EOF") => {
    const body = new FormData();
    body.set("file", new Blob([bytes], { type: "application/pdf" }), "報價單.pdf");
    body.set("path", directory);
    return fetch(`${baseUrl}/api/${admin ? "admin/" : ""}file/document/upload`, {
      method: "POST", body,
      headers: id ? { authorization: `Bearer ${await fixtureToken({ id })}` } : {},
    });
  };
  assert.equal((await upload(chat, undefined, false)).status, 401);
  assert.equal((await upload(chat, otherUserId, false)).status, 404);
  assert.equal((await upload(chat, otherSellerId, true)).status, 404);
  assert.equal((await upload(product, userId, false)).status, 403);
  assert.equal((await upload(product, otherSellerId, true)).status, 404);
  assert.equal((await upload(`chat/${inactiveRoomId}`, adminId, true)).status, 404);
  // Removed admin uploads must not reach storage, even with authorized callers.
  for (const id of [sellerId, employeeId, adminId]) {
    assert.equal((await upload(chat, id, true, "not PDF")).status, 404);
    const body = new FormData();
    body.set("file", new Blob(["not video"], { type: "video/mp4" }), "test.mp4");
    body.set("path", chat);
    const response = await fetch(`${baseUrl}/api/admin/file/video/upload`, {
      method: "POST", body, headers: { authorization: `Bearer ${await fixtureToken({ id })}` },
    });
    assert.equal(response.status, 404);
  }
  // The separate user document upload still validates content without R2 writes.
  assert.equal((await upload(chat, userId, false, "not PDF")).status, 400);
  const attachment = { url: `https://storage.example.test/files/${chat}/quotation.pdf`, mimeType: "application/pdf", name: "報價單.pdf", size: 2048 };
  for (const [id, admin, sync, senderType] of [
    [userId, false, false, "user"], [userId, false, true, "user"],
    [sellerId, true, false, "seller"], [employeeId, true, true, "seller"], [adminId, true, true, "admin"],
  ] as const) {
    const prefix = `/api/${admin ? "admin/" : ""}chatroom/${sync ? "sync/" : ""}`;
    const response = await fetch(`${baseUrl}${prefix}message/${roomId}`, {
      method: "POST", headers: { authorization: `Bearer ${await fixtureToken({ id })}`, "content-type": "application/json" },
      body: JSON.stringify({ senderType, content: null, attachments: [attachment] }),
    });
    assert.equal(response.status, 200);
    const data = (await response.json() as any).data;
    for (const [key, value] of Object.entries(attachment)) assert.equal(data.attachments[0][key], value);
    const history = await fetch(`${baseUrl}${prefix}history/${roomId}`, { headers: { authorization: `Bearer ${await fixtureToken({ id })}` } });
    const messages = (await history.json() as any).data.messages;
    assert(messages.some((message: any) => message.id === data.id && message.attachments[0]?.name === attachment.name));
  }
}
