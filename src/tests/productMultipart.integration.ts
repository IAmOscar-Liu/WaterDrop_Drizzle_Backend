import "../lib/env";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { AddressInfo } from "node:net";
import { eq } from "drizzle-orm";
import app from "../app";
import db, { client } from "../lib/initDB";
import * as schema from "../db/schema";
import { fixtureToken } from "./accountSessionFixture";
import { assertProductMultipartAccess, createProduct, updateProduct, findProductMultipartReplay, ProductMultipartRequest } from "../repository/product";

async function run() {
  assert.equal(process.env.NODE_ENV, "test");
  assert.equal(process.env.TEST_DATABASE_MANAGED, "true");
  const server = app.listen(0, "127.0.0.1");
  await new Promise<void>((resolve) => server.once("listening", resolve));
  const base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  try {
    const [seller, otherSeller, admin, employee] = await db.insert(schema.accountTable).values(
      (["seller", "seller", "admin", "employee"] as const).map((role) => ({ role, profileCompletedAt: new Date(), emailVerifiedAt: new Date(),
        email: `${randomUUID()}@example.test`, password: "unused", realName: "Multipart fixture", phone: "0900000000" })),
    ).returning();
    const [group] = await db.insert(schema.accountGroupTable).values({ parentId: seller.id }).returning();
    await db.update(schema.accountTable).set({ accountGroupId: group.id }).where(eq(schema.accountTable.id, employee.id));
    const input = { sellerId: seller.id, name: "測試商品", description: "商品說明", images: ["https://storage.test/cover.png"] };
    const variants = [{ price: 100, stock: 20, images: ["https://storage.test/variant.png"] }];
    const request: ProductMultipartRequest = { key: `product-multipart:${seller.id}:${randomUUID()}`, path: "product/create", fingerprint: randomUUID() };
    assert.equal(await findProductMultipartReplay(request, seller.id), null);
    const results = await Promise.all([1, 2].map(() => createProduct({ ...input, id: randomUUID() }, undefined, variants, seller.id, { ...request })));
    assert.equal(results[0]!.id, results[1]!.id, "Concurrent requests must create only one product");
    const id = results[0]!.id;
    assert.equal((await findProductMultipartReplay(request, seller.id))!.id, id);
    assert.equal((await db.query.idempotencyKeyTable.findFirst({ where: eq(schema.idempotencyKeyTable.key, request.key) }))!.status, "completed");
    await assert.rejects(findProductMultipartReplay({ ...request, fingerprint: "changed" }, seller.id), (error: any) => error.code === "IDEMPOTENCY_KEY_CONFLICT");
    await assert.rejects(assertProductMultipartAccess(otherSeller.id, id), (error: any) => error.statusCode === 403);
    await assert.rejects(assertProductMultipartAccess(employee.id, id), (error: any) => error.statusCode === 403);
    await assert.rejects(assertProductMultipartAccess(seller.id, undefined, otherSeller.id));
    await assertProductMultipartAccess(admin.id, id);
    const retained = Array.from({ length: 25 }, (_, i) => `https://storage.test/old-${i}.png`);
    const added = Array.from({ length: 20 }, (_, i) => `https://storage.test/new-${i}.png`);
    const updateRequest = { key: `product-multipart:${seller.id}:${randomUUID()}`, path: `product/${id}`, fingerprint: randomUUID() };
    const updated = await updateProduct(id, { images: [...retained, ...added] }, undefined,
      [{ id: results[0]!.variants[0].id, images: [added[0]] }], seller.id, updateRequest);
    assert.equal(updated!.images!.length, 45);
    assert.deepEqual(updated!.variants[0].images, [added[0]]);
    const replay = { ...updateRequest, replayed: false };
    const repeated = await updateProduct(id, { images: ["should never be written"] }, undefined, undefined, seller.id, replay);
    assert.equal(replay.replayed, true);
    assert.deepEqual(repeated!.images, updated!.images);
    const failed = { key: `product-multipart:${seller.id}:${randomUUID()}`, path: `product/${id}`, fingerprint: randomUUID() };
    await assert.rejects(updateProduct(id, { name: "回滾商品" }, undefined, [{ id: randomUUID(), stock: 3 }], seller.id, failed));
    assert.equal(await db.query.idempotencyKeyTable.findFirst({ where: eq(schema.idempotencyKeyTable.key, failed.key) }), undefined);
    assert.equal((await db.query.productTable.findFirst({ where: eq(schema.productTable.id, id) }))!.name, input.name);
    const http = async (path: string, actor: string | undefined, payload: unknown, file = "not an image", key: string | undefined = randomUUID(), method = "POST") => {
      const body = new FormData(); body.set("payload", JSON.stringify(payload));
      body.append("files", new Blob([file], { type: "image/png" }), "image.png");
      return fetch(`${base}/api/admin/product/${path}`, { method, body,
        headers: { ...(actor ? { authorization: `Bearer ${await fixtureToken({ id: actor })}` } : {}), ...(key ? { "Idempotency-Key": key } : {}) } });
    };
    const fileId = randomUUID();
    const payload = { ...input, fileIds: [fileId], images: [{ fileId }], variants };
    assert.equal((await http("create-with-images", undefined, payload)).status, 401);
    assert.equal((await http("create-with-images", employee.id, payload)).status, 403);
    assert.equal((await http("create-with-images", otherSeller.id, payload)).status, 403);
    assert.equal((await http("create-with-images", seller.id, payload)).status, 400);
    assert.equal((await http("create-with-images", seller.id, payload, "bad", "bad-key")).status, 400);
    assert.equal((await http(`${id}/with-images`, otherSeller.id, { fileIds: [fileId], images: [{ fileId }] }, "bad", randomUUID(), "PUT")).status, 403);
    assert.equal((await http(`${id}/with-images`, seller.id, { fileIds: [fileId], images: [{ fileId }] }, "bad", randomUUID(), "PUT")).status, 400);
    // Existing JSON creation and update remain valid.
    const headers = { authorization: `Bearer ${await fixtureToken({ id: seller.id })}`, "content-type": "application/json" };
    const oldCreate = await fetch(`${base}/api/admin/product/create`, { method: "POST", headers, body: JSON.stringify({ ...input, variants }) });
    assert.equal(oldCreate.status, 200);
    const oldId = ((await oldCreate.json()) as any).data.id;
    const oldUpdate = await fetch(`${base}/api/admin/product/${oldId}`, { method: "PUT", headers, body: JSON.stringify({ images: [] }) });
    assert.equal(oldUpdate.status, 200);
    await db.update(schema.productTable).set({ deletedAt: new Date() }).where(eq(schema.productTable.id, id));
    await assert.rejects(findProductMultipartReplay(request, seller.id), (error: any) => error.statusCode === 409);
    console.log("Product multipart integration: authorization, atomic idempotency, concurrency, rollback, image counts and JSON compatibility passed");
  } finally {
    await new Promise<void>((resolve) => server.close(() => resolve()));
    await client.end();
  }
}
run().catch((error) => { console.error(error); process.exitCode = 1; });
