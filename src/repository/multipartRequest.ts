import { eq } from "drizzle-orm";
import * as schema from "../db/schema";
import db from "../lib/initDB";
import { CustomError } from "../lib/error";

type Transaction = Parameters<Parameters<typeof db.transaction>[0]>[0];
export type MultipartRequest = { key: string; path: string; fingerprint: string; replayed?: boolean };

function completedResource(row: typeof schema.idempotencyKeyTable.$inferSelect, request: MultipartRequest) {
  if (row.requestPath !== request.path || (row.requestData as { fingerprint?: string }).fingerprint !== request.fingerprint) {
    throw new CustomError("Idempotency-Key was used for a different request", 409, "IDEMPOTENCY_KEY_CONFLICT");
  }
  const id = (row.responseData as { resourceId?: string } | null)?.resourceId;
  if (row.status !== "completed" || !id) throw new CustomError("Request is still processing", 409, "IDEMPOTENCY_IN_PROGRESS");
  return id;
}

export async function findMultipartRequest(request: MultipartRequest) {
  const row = await db.query.idempotencyKeyTable.findFirst({ where: eq(schema.idempotencyKeyTable.key, request.key) });
  return row ? completedResource(row, request) : null;
}

export async function claimMultipartRequest(tx: Transaction, request: MultipartRequest) {
  const inserted = await tx.insert(schema.idempotencyKeyTable).values({ key: request.key, requestPath: request.path,
    requestData: { fingerprint: request.fingerprint } }).onConflictDoNothing().returning({ id: schema.idempotencyKeyTable.id });
  const [row] = await tx.select().from(schema.idempotencyKeyTable).where(eq(schema.idempotencyKeyTable.key, request.key)).for("update");
  if (inserted.length) return null;
  const id = completedResource(row, request);
  request.replayed = true;
  return id;
}

export async function completeMultipartRequest(tx: Transaction, request: MultipartRequest, resourceId: string) {
  await tx.update(schema.idempotencyKeyTable).set({ status: "completed", responseData: { resourceId } })
    .where(eq(schema.idempotencyKeyTable.key, request.key));
}
