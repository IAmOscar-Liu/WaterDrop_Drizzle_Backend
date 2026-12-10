import { and, eq, isNull } from "drizzle-orm";
import * as schema from "../db/schema";
import db from "../lib/initDB";
import { CustomError } from "../lib/error";
import { ChatroomActor, assertChatroomUploadAccess } from "./chatroom";
import { resolveAdminSellerScope } from "./adminScope";

export async function assertDocumentUploadAccess(directory: string, actor: ChatroomActor) {
  const [kind, id] = directory.split("/");
  if (kind === "chat") return assertChatroomUploadAccess(id, actor);
  if (actor.kind !== "account") throw new CustomError("Only sellers and administrators can upload product documents", 403);
  const scope = await resolveAdminSellerScope(actor.id);
  const product = await db.query.productTable.findFirst({
    columns: { id: true },
    where: and(eq(schema.productTable.id, id), isNull(schema.productTable.deletedAt),
      scope.isPlatformAdmin ? undefined : eq(schema.productTable.sellerId, scope.sellerId!)),
  });
  if (!product) throw new CustomError("Product is unavailable", 404);
}
