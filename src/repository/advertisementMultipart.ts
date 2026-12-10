import { and, eq, ne } from "drizzle-orm";
import * as schema from "../db/schema";
import db from "../lib/initDB";
import { CustomError } from "../lib/error";
import { getActiveAdminAccount } from "./adminScope";
import { claimMultipartRequest, completeMultipartRequest, findMultipartRequest, MultipartRequest } from "./multipartRequest";

export async function assertAdvertisementMultipartAccess(accountId: string, advertisementId?: string, productId?: string) {
  const account = await getActiveAdminAccount(accountId);
  if (account.role === "employee") throw new CustomError("Employees cannot create or update advertisements", 403);
  if (advertisementId) {
    const ad = await db.query.advertisementTable.findFirst({ where: eq(schema.advertisementTable.id, advertisementId) });
    if (!ad) throw new CustomError("Advertisement not found", 404);
    productId = ad.productId;
  }
  if (!productId) throw new CustomError("productId is required", 400);
  const product = await db.query.productTable.findFirst({ where: eq(schema.productTable.id, productId) });
  if (!product) throw new CustomError("Product not found", 404);
  if (account.role !== "admin" && product.sellerId !== account.id) throw new CustomError("Only the product seller or a platform admin may manage its advertisements", 403);
  return product.id;
}

export async function assertAdvertisementCreateAvailable(productId: string) {
  const [current] = await db.select({ id: schema.advertisementTable.id }).from(schema.advertisementTable)
    .innerJoin(schema.advertisementStatsTable, eq(schema.advertisementStatsTable.advertisementId, schema.advertisementTable.id))
    .where(and(eq(schema.advertisementTable.productId, productId), ne(schema.advertisementStatsTable.status, "archived"))).limit(1);
  if (current) throw new CustomError("This product already has a non-archived advertisement", 409);
}

export async function findAdvertisementMultipartReplay(request: MultipartRequest, accountId: string) {
  const id = await findMultipartRequest(request);
  if (!id) return null;
  await assertAdvertisementMultipartAccess(accountId, id);
  return db.query.advertisementTable.findFirst({ where: eq(schema.advertisementTable.id, id) });
}

export async function updateAdvertisementMultipart(advertisementId: string,
  updates: Pick<schema.Advertisement, "video_url"> & Partial<Pick<schema.Advertisement, "title" | "description">>,
  accountId: string, request: MultipartRequest) {
  return db.transaction(async (tx) => {
    const [ad] = await tx.select().from(schema.advertisementTable).where(eq(schema.advertisementTable.id, advertisementId)).for("update");
    if (!ad) throw new CustomError("Advertisement not found", 404);
    const [product] = await tx.select().from(schema.productTable).where(eq(schema.productTable.id, ad.productId)).for("update");
    if (!product) throw new CustomError("Product not found", 404);
    const account = await getActiveAdminAccount(accountId);
    if (account.role === "employee" || (account.role !== "admin" && product.sellerId !== account.id)) throw new CustomError("Only the product seller or a platform admin may update its advertisement", 403);
    const replayId = await claimMultipartRequest(tx, request);
    if (replayId) {
      if (replayId !== advertisementId) throw new CustomError("Idempotency-Key targets a different advertisement", 409, "IDEMPOTENCY_KEY_CONFLICT");
      return ad;
    }
    const [updated] = await tx.update(schema.advertisementTable).set(updates).where(eq(schema.advertisementTable.id, ad.id)).returning();
    await completeMultipartRequest(tx, request, ad.id);
    return updated;
  });
}
