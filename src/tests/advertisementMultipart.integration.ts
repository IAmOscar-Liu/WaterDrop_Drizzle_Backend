import "../lib/env";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { AddressInfo } from "node:net";
import { eq } from "drizzle-orm";
import app from "../app";
import db, { client } from "../lib/initDB";
import * as schema from "../db/schema";
import { fixtureToken } from "./accountSessionFixture";
import { createAdvertisement } from "../repository/advertisement";
import { assertAdvertisementMultipartAccess, assertAdvertisementCreateAvailable, findAdvertisementMultipartReplay, updateAdvertisementMultipart } from "../repository/advertisementMultipart";
import { MultipartRequest } from "../repository/multipartRequest";

async function run() {
  assert.equal(process.env.NODE_ENV, "test");
  assert.equal(process.env.TEST_DATABASE_MANAGED, "true");
  const server = app.listen(0, "127.0.0.1");
  await new Promise<void>((resolve) => server.once("listening", resolve));
  const base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  try {
    const [seller, other, admin, employee] = await db.insert(schema.accountTable).values(
      (["seller", "seller", "admin", "employee"] as const).map((role) => ({ role, profileCompletedAt: new Date(), emailVerifiedAt: new Date(),
        email: `${randomUUID()}@example.test`, password: "unused", realName: "Advertisement multipart fixture", phone: "0900000000" })),
    ).returning();
    const [group] = await db.insert(schema.accountGroupTable).values({ parentId: seller.id }).returning();
    await db.update(schema.accountTable).set({ accountGroupId: group.id }).where(eq(schema.accountTable.id, employee.id));
    const products = await db.insert(schema.productTable).values([seller.id, seller.id, other.id].map((sellerId) => ({
      sellerId, name: "廣告商品", description: "說明",
    }))).returning();
    const productId = products[0].id;
    const input = { productId, title: "廣告標題", description: "說明", video_url: "https://storage.test/original.mp4" };
    const request: MultipartRequest = { key: `advertisement-multipart:${seller.id}:${randomUUID()}`, path: "advertisement/create", fingerprint: randomUUID() };
    assert.equal(await findAdvertisementMultipartReplay(request, seller.id), null);
    const ads = await Promise.all([1, 2].map(() => createAdvertisement({ ...input, id: randomUUID() }, seller.id, { ...request })));
    assert.equal(ads[0].id, ads[1].id);
    const ad = ads[0];
    assert.equal((await db.select().from(schema.advertisementTable).where(eq(schema.advertisementTable.productId, productId))).length, 1);
    const statsBefore = await db.query.advertisementStatsTable.findFirst({ where: eq(schema.advertisementStatsTable.advertisementId, ad.id) });
    assert.equal(statsBefore!.status, "paused");
    assert.equal(statsBefore!.balance, 0);
    const fundingBefore = await db.select().from(schema.advertisementCoinFundingAccountTable).where(eq(schema.advertisementCoinFundingAccountTable.advertisementId, ad.id));
    assert.equal((await findAdvertisementMultipartReplay(request, seller.id))!.id, ad.id);
    await assert.rejects(findAdvertisementMultipartReplay({ ...request, fingerprint: "different" }, seller.id), (error: any) => error.code === "IDEMPOTENCY_KEY_CONFLICT");
    await assert.rejects(assertAdvertisementMultipartAccess(other.id, ad.id), (error: any) => error.statusCode === 403);
    await assert.rejects(assertAdvertisementMultipartAccess(employee.id, ad.id), (error: any) => error.statusCode === 403);
    await assertAdvertisementMultipartAccess(admin.id, ad.id);
    await assert.rejects(assertAdvertisementCreateAvailable(productId), (error: any) => error.statusCode === 409);
    const rejected = { ...request, key: `advertisement-multipart:${seller.id}:${randomUUID()}` };
    await assert.rejects(createAdvertisement({ ...input, id: randomUUID() }, seller.id, rejected), (error: any) => error.statusCode === 409);
    assert.equal(await db.query.idempotencyKeyTable.findFirst({ where: eq(schema.idempotencyKeyTable.key, rejected.key) }), undefined);
    const updateRequest: MultipartRequest = { key: `advertisement-multipart:${seller.id}:${randomUUID()}`, path: `advertisement/${ad.id}`, fingerprint: randomUUID() };
    const changes = await Promise.all([1, 2].map((i) => updateAdvertisementMultipart(ad.id,
      { video_url: `https://storage.test/replacement-${i}.mp4`, description: null }, seller.id, { ...updateRequest })));
    assert.equal(changes[0].video_url, changes[1].video_url);
    assert.equal(changes[0].description, null);
    assert.equal(changes[0].title, input.title);
    assert.deepEqual(await db.query.advertisementStatsTable.findFirst({ where: eq(schema.advertisementStatsTable.advertisementId, ad.id) }), statsBefore);
    assert.deepEqual(await db.select().from(schema.advertisementCoinFundingAccountTable).where(eq(schema.advertisementCoinFundingAccountTable.advertisementId, ad.id)), fundingBefore);
    await assert.rejects(updateAdvertisementMultipart(ad.id, { video_url: "https://storage.test/forged.mp4" }, other.id, { ...updateRequest }), (error: any) => error.statusCode === 403);
    const http = async (path: string, actor: string | undefined, payload: unknown, method = "POST", validVideo = false) => {
      const form = new FormData(); form.set("payload", JSON.stringify(payload));
      const bytes = validVideo ? Buffer.from("000000186674797069736f6d0000020069736f6d69736f32", "hex") : Buffer.from("not a video");
      form.append("files", new Blob([bytes], { type: "video/mp4" }), "廣告.mp4");
      return fetch(`${base}/api/admin/advertisement/${path}`, { method, body: form,
        headers: { "Idempotency-Key": randomUUID(), ...(actor ? { authorization: `Bearer ${await fixtureToken({ id: actor })}` } : {}) } });
    };
    const payload = { productId: products[1].id, title: "新廣告" };
    assert.equal((await http("create-with-video", undefined, payload)).status, 401);
    assert.equal((await http("create-with-video", other.id, payload)).status, 403);
    assert.equal((await http("create-with-video", employee.id, payload)).status, 403);
    assert.equal((await http("create-with-video", seller.id, payload)).status, 400);
    assert.equal((await http("create-with-video", admin.id, payload)).status, 400);
    assert.equal((await http("create-with-video", seller.id, { ...payload, productId }, "POST", true)).status, 409, "Current-ad guard must reject before R2 upload");
    assert.equal((await http(`${ad.id}/with-video`, other.id, {}, "PUT")).status, 403);
    assert.equal((await http(`${ad.id}/with-video`, seller.id, {}, "PUT")).status, 400);
    assert.equal((await http(`${ad.id}/with-video`, seller.id, { productId: products[1].id }, "PUT")).status, 400);
    const headers = { authorization: `Bearer ${await fixtureToken({ id: seller.id })}`, "content-type": "application/json" };
    const oldCreate = await fetch(`${base}/api/admin/advertisement/create`, { method: "POST", headers,
      body: JSON.stringify({ productId: products[1].id, title: "JSON 廣告", video_url: "https://storage.test/json.mp4" }) });
    assert.equal(oldCreate.status, 200);
    const oldUpdate = await fetch(`${base}/api/admin/advertisement/${ad.id}`, { method: "PUT", headers, body: JSON.stringify({ title: "JSON 修改" }) });
    assert.equal(oldUpdate.status, 200);
    // Creative updates preserve the existing JSON policy for archived ads.
    await db.update(schema.advertisementTable).set({ archivedAt: new Date() }).where(eq(schema.advertisementTable.id, ad.id));
    await db.update(schema.advertisementStatsTable).set({ status: "archived" }).where(eq(schema.advertisementStatsTable.advertisementId, ad.id));
    const archivedUpdate = await updateAdvertisementMultipart(ad.id, { video_url: "https://storage.test/archive-edit.mp4" }, seller.id,
      { ...updateRequest, key: `advertisement-multipart:${seller.id}:${randomUUID()}` });
    assert.equal(archivedUpdate.video_url, "https://storage.test/archive-edit.mp4");
    assert.equal((await db.query.advertisementStatsTable.findFirst({ where: eq(schema.advertisementStatsTable.advertisementId, ad.id) }))!.status, "archived");
    const replacement = await createAdvertisement({ ...input, id: randomUUID() }, seller.id,
      { ...request, key: `advertisement-multipart:${seller.id}:${randomUUID()}` });
    assert.equal(replacement.replacementOfAdvertisementId, ad.id);
    console.log("Advertisement multipart integration: atomic retries, ownership, current-ad/replacement rules, JSON compatibility and unchanged financial state passed");
  } finally {
    await new Promise<void>((resolve) => server.close(() => resolve()));
    await client.end();
  }
}
run().catch((error) => { console.error(error); process.exitCode = 1; });
