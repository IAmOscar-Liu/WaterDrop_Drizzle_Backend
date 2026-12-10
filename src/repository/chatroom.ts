import { attachReplyQuotes, chatMessageReplyQuote } from "./chatReplies";
import { createHash } from "node:crypto";
import { visibleChatOrder } from "../lib/chatOrder";
import { findReusableProductChatroom } from "./orderChatroom";
import { decodeChatCursor, encodeChatCursor } from "../lib/chatCursor";
import { appendChatEvent, canonicalChatMessage, chatListState, lockChatFeed, lockRoomFeed, publishChatRead, publishChatRoom, readChatSummaries, listChatSnapshot, visibleChatRoomCondition } from "./chatroomSync";
import {
  and,
  count,
  eq,
  gte,
  inArray,
  isNull,
  lte,
  ne,
  SQL,
  sql,
} from "drizzle-orm";
import * as schema from "../db/schema";
import db from "../lib/initDB";
import { CustomError } from "../lib/error";
import { resolveAdminSellerScope } from "./adminScope";
import { minimumVariantPrice } from "./utils/product";
import { chatMessageMutationWindowMinutes, isDeletedChatMessage } from "../lib/chatMessageState";
import { compactConditions, getPagination, getTotalPages } from "./utils/query";

function legacyChatRoom<T extends { version: number; accessVersion: number }>(room: T) {
  const { version, accessVersion, ...legacy } = room;
  return legacy;
}

function legacyChatMessage<T extends { version: number; clientMessageId: string | null; senderIdentity?: string | null; requestFingerprint?: string | null }>(message: T) {
  const { version, clientMessageId, senderIdentity, requestFingerprint, ...legacy } = message;
  return legacy;
}

export async function mutateChatMessage(input: {
  actor: ChatroomActor;
  chatRoomId: string;
  messageId: string;
  remove: boolean;
  content?: string | null;
  expectedVersion?: number;
}) {
  const access = await resolveChatroomAccess(input.actor);
  return db.transaction(async (tx) => {
    const userId = await lockRoomFeed(tx, input.chatRoomId);
    const [room] = await tx.select().from(schema.chatRoomTable)
      .where(and(accessibleRoomCondition(input.chatRoomId, access), eq(schema.chatRoomTable.userId, userId))).for("update");
    if (!room) throw new CustomError("Chat room is unavailable", 404);
    const [message] = await tx.select().from(schema.chatMessageTable)
      .where(and(eq(schema.chatMessageTable.id, input.messageId), eq(schema.chatMessageTable.chatRoomId, room.id))).for("update");
    if (!message) throw new CustomError("Message is unavailable", 404);
    const identity = `${input.actor.kind}:${input.actor.id}`;
    // Old app rows can safely be attributed to the room's one user. A shared
    // seller/admin role alone is never enough to attribute an old account row.
    const ownsMessage = message.senderIdentity === identity ||
      (!message.senderIdentity && input.actor.kind === "user" && message.senderType === "user" && room.userId === input.actor.id);
    if (!ownsMessage) throw new CustomError("You can only change your own messages", 403, "CHAT_MESSAGE_NOT_OWNER");
    const windowMinutes = chatMessageMutationWindowMinutes();
    const [clock] = await tx.select({ now: sql<Date>`clock_timestamp()`, ageMs: sql<number>`extract(epoch from (clock_timestamp() - ${schema.chatMessageTable.createdAt})) * 1000` })
      .from(schema.chatMessageTable).where(eq(schema.chatMessageTable.id, message.id));
    if (windowMinutes !== null && (Number(clock.ageMs) < 0 || Number(clock.ageMs) >= windowMinutes * 60_000)) {
      throw new CustomError("The configured message update/delete window has expired", 403, "CHAT_MESSAGE_WINDOW_EXPIRED");
    }
    const attachments = await tx.query.chatMessageAttachmentTable.findMany({ where: eq(schema.chatMessageAttachmentTable.chatMessageId, message.id) });
    if (isDeletedChatMessage(message)) {
      if (!input.remove) throw new CustomError("Deleted messages cannot be edited", 409, "CHAT_MESSAGE_DELETED");
      return canonicalChatMessage({ ...message, attachments, replyTo: null });
    }
    if (input.expectedVersion !== undefined && input.expectedVersion !== message.version) {
      throw new CustomError("Message changed; refresh before trying again", 409, "CHAT_MESSAGE_VERSION_CONFLICT");
    }
    const content = input.remove ? null : input.content ?? null;
    if (!input.remove && !content?.trim() && !attachments.length) {
      throw new CustomError("Text or attachments are required", 400);
    }
    const now = new Date(clock.now);
    await tx.update(schema.chatMessageTable).set({ version: sql`${schema.chatMessageTable.version} + 1`, updatedAt: now,
      ...(input.remove ? { deletedAt: now, isRead: true } : { content, editedAt: now }) })
      .where(eq(schema.chatMessageTable.id, message.id));
    const canonical = canonicalChatMessage((await attachReplyQuotes(tx, [(await tx.query.chatMessageTable.findFirst({
      where: eq(schema.chatMessageTable.id, message.id), with: { attachments: true },
    }))!]))[0]);
    // Preserve sequence/type while removing stale content from retained events.
    // A client behind the live cursor can upsert the current row without a reset.
    const quote = chatMessageReplyQuote(canonical);
    const patchMessage = (value: unknown) => {
      if (!value || typeof value !== "object") return value;
      const row = value as Record<string, any>;
      if (row.id === message.id) return canonical;
      return row.replyTo?.id === message.id ? { ...row, replyTo: quote } : row;
    };
    for (const table of [schema.chatFeedEventTable, schema.adminChatFeedEventTable]) {
      const events = await tx.select().from(table)
        .where(and(eq(table.chatRoomId, room.id), sql`(
          ${table.payload} #>> '{message,id}' = ${message.id}
          or ${table.payload} #>> '{message,replyTo,id}' = ${message.id}
          or ${table.payload} #>> '{room,lastMessage,id}' = ${message.id}
          or ${table.payload} #>> '{room,lastMessage,replyTo,id}' = ${message.id}
          or ${table.payload} #>> '{changedMessage,id}' = ${message.id}
          or ${table.payload} #>> '{changedMessage,replyTo,id}' = ${message.id}
        )`));
      for (const event of events) {
        const payload = event.payload as Record<string, any>;
        const patched = { ...payload,
          ...(payload.message ? { message: patchMessage(payload.message) } : {}),
          ...(payload.changedMessage ? { changedMessage: patchMessage(payload.changedMessage) } : {}),
          ...(payload.room?.lastMessage ? { room: { ...payload.room, lastMessage: patchMessage(payload.room.lastMessage) } } : {}),
        };
        const ownerCondition = "scope" in event
          ? eq(schema.adminChatFeedEventTable.scope, event.scope)
          : eq(schema.chatFeedEventTable.userId, event.userId);
        await tx.update(table).set({ payload: patched }).where(and(ownerCondition, eq(table.sequence, event.sequence)));
      }
    }
    await publishChatRoom(tx, room.id, canonical);
    return canonical;
  });
}

export type ChatroomActor =
  | { kind: "user"; id: string }
  | { kind: "account"; id: string };

type ChatroomAccess = {
  condition?: SQL;
  senderType: schema.ChatMessage["senderType"];
};

async function resolveChatroomAccess(actor: ChatroomActor): Promise<ChatroomAccess> {
  if (!actor.id) throw new CustomError("Unauthorized", 401);
  if (actor.kind === "user") {
    const user = await db.query.userTable.findFirst({
      columns: { id: true },
      where: eq(schema.userTable.id, actor.id),
    });
    if (!user) throw new CustomError("Unauthorized", 401);
    return { condition: eq(schema.chatRoomTable.userId, actor.id), senderType: "user" };
  }
  const scope = await resolveAdminSellerScope(actor.id);
  return {
    condition: scope.isPlatformAdmin
      ? undefined
      : eq(schema.chatRoomTable.accountId, scope.sellerId!),
    senderType: scope.isPlatformAdmin ? "admin" : "seller",
  };
}

function accessibleRoomCondition(chatRoomId: string, access: ChatroomAccess) {
  return and(
    eq(schema.chatRoomTable.id, chatRoomId),
    eq(schema.chatRoomTable.status, "active"),
    access.condition,
  );
}

export async function assertChatroomUploadAccess(chatRoomId: string, actor: ChatroomActor, senderType?: schema.ChatMessage["senderType"]) {
  const access = await resolveChatroomAccess(actor);
  if (senderType) requireActorRole(senderType, access);
  const room = await db.query.chatRoomTable.findFirst({
    columns: { id: true },
    where: accessibleRoomCondition(chatRoomId, access),
  });
  if (!room) throw new CustomError("Chat room is unavailable", 404);
}

function requireActorRole(role: schema.ChatMessage["senderType"], access: ChatroomAccess) {
  if (role !== access.senderType) {
    throw new CustomError("Chat role does not match the authenticated account", 403);
  }
}

function chatRoomHasMessagesCondition() {
  return sql`EXISTS (
    SELECT 1
    FROM ${schema.chatMessageTable} cm
    WHERE cm.chat_room_id = ${schema.chatRoomTable.id}
  )`;
}

function getVariantDisplayName(
  variant:
    | Pick<schema.ProductVariant, "name" | "optionValues">
    | null
    | undefined,
) {
  if (!variant) {
    return null;
  }

  const name = variant.name?.trim();
  if (name) {
    return name;
  }

  const optionValues = variant.optionValues;
  if (
    optionValues &&
    typeof optionValues === "object" &&
    !Array.isArray(optionValues)
  ) {
    const values = Object.values(optionValues as Record<string, unknown>)
      .map((value) => (value == null ? "" : String(value).trim()))
      .filter(Boolean);

    return values.length > 0 ? values.join(" / ") : null;
  }

  return null;
}

function getChatRoomLookupCondition({
  userId,
  accountId,
  productId,
  productVariantId,
  orderId,
}: {
  userId: string;
  accountId: string | null;
  productId: string | null;
  productVariantId: string | null;
  orderId: string | null;
}) {
  return and(
    eq(schema.chatRoomTable.userId, userId),
    accountId === null
      ? isNull(schema.chatRoomTable.accountId)
      : eq(schema.chatRoomTable.accountId, accountId),
    productId === null
      ? isNull(schema.chatRoomTable.productId)
      : eq(schema.chatRoomTable.productId, productId),
    productVariantId === null
      ? isNull(schema.chatRoomTable.productVariantId)
      : eq(schema.chatRoomTable.productVariantId, productVariantId),
    orderId === null
      ? isNull(schema.chatRoomTable.orderId)
      : eq(schema.chatRoomTable.orderId, orderId),
  );
}

/**
 * Finds an existing chat room or creates a new one.
 * This is a robust "get or create" pattern that prevents duplicate rooms.
 *
 * @param userId The ID of the user.
 * @param accountId The ID of the admin or seller.
 * @param productId Optional ID of the product the chat is about.
 * @returns The existing or newly created chat room.
 */
export async function findOrCreateChatRoom({
  userId,
  accountId,
  productId,
  productVariantId,
  orderId,
}: {
  userId: string;
  accountId?: string | null;
  productId?: string | null;
  productVariantId?: string | null;
  orderId?: string | null;
}) {
  const lookup = {
    userId,
    accountId: accountId ?? null,
    productId: productId ?? null,
    productVariantId: productVariantId ?? null,
    orderId: orderId ?? null,
  };

  if (lookup.productId && !lookup.productVariantId) {
    throw new CustomError("productVariantId is required for product chat rooms", 400);
  }

  if (!lookup.productId && lookup.productVariantId) {
    throw new CustomError("productId is required when productVariantId is provided", 400);
  }

  return db.transaction(async (tx) => {
    let roomChanged = false;
    const [user] = await tx
      .select({ id: schema.userTable.id })
      .from(schema.userTable)
      .where(eq(schema.userTable.id, userId));

    if (!user) {
      throw new CustomError("User not found", 404);
    }
    await lockChatFeed(tx, userId);

    // These referenced rows are read-only here. Avoid taking locks in the
    // reverse order of refund writes, which may concurrently create this room.
    if (lookup.productId && lookup.productVariantId) {
      const [variant] = await tx
        .select({ productId: schema.productVariantTable.productId, sellerId: schema.productTable.sellerId })
        .from(schema.productVariantTable)
        .innerJoin(schema.productTable, eq(schema.productTable.id, schema.productVariantTable.productId))
        .where(eq(schema.productVariantTable.id, lookup.productVariantId));
      if (!variant || variant.productId !== lookup.productId) {
        throw new CustomError("Product variant not found", 404);
      }
      if (lookup.accountId && lookup.accountId !== variant.sellerId) {
        throw new CustomError("Account does not match the product seller", 400);
      }
      lookup.accountId = variant.sellerId;
    }

    let recipient: schema.Account | undefined;
    if (lookup.accountId) {
      [recipient] = await tx.select().from(schema.accountTable)
        .where(and(
          eq(schema.accountTable.id, lookup.accountId),
          eq(schema.accountTable.status, "active"),
          isNull(schema.accountTable.deletedAt),
          inArray(schema.accountTable.role, ["seller", "admin"]),
        )).for("share");
      if (!recipient) throw new CustomError("Chat recipient not found", 404);
    }

    if (lookup.orderId) {
      const [order] = await tx.select({ id: schema.orderTable.id }).from(schema.orderTable)
        .where(and(eq(schema.orderTable.id, lookup.orderId), eq(schema.orderTable.userId, userId)));
      if (!order) throw new CustomError("Order not found", 404);
      if (lookup.productId || recipient?.role === "seller") {
        const [item] = await tx.select({ id: schema.orderItemTable.id }).from(schema.orderItemTable)
          .innerJoin(schema.productTable, eq(schema.productTable.id, schema.orderItemTable.productId))
          .where(and(
            eq(schema.orderItemTable.orderId, lookup.orderId),
            lookup.productId ? eq(schema.orderItemTable.productId, lookup.productId) : undefined,
            lookup.productVariantId ? eq(schema.orderItemTable.productVariantId, lookup.productVariantId) : undefined,
            recipient?.role === "seller" ? eq(schema.productTable.sellerId, recipient.id) : undefined,
          )).limit(1);
        if (!item) throw new CustomError("Order does not contain the selected product or seller", 400);
      }
    }

    const activateChatRoom = async (room: schema.ChatRoom) => {
      if (room.status === "active") return room;

      const [updatedRoom] = await tx
        .update(schema.chatRoomTable)
        .set({ status: "active", accessVersion: room.accessVersion + 1 })
        .where(eq(schema.chatRoomTable.id, room.id))
        .returning();

      roomChanged = true;
      return updatedRoom ?? room;
    };

    let [existingRoom] = await tx.select().from(schema.chatRoomTable)
      .where(getChatRoomLookupCondition(lookup)).for("update");

    if ((!lookup.orderId || !existingRoom) && lookup.accountId && lookup.productId && lookup.productVariantId) {
      const reusable = await findReusableProductChatroom(tx, {
        userId, accountId: lookup.accountId, productId: lookup.productId,
        productVariantId: lookup.productVariantId,
      });
      if (reusable) {
        existingRoom = reusable;
        if (lookup.orderId && reusable.orderId !== lookup.orderId) {
          [existingRoom] = await tx.update(schema.chatRoomTable).set({ orderId: lookup.orderId })
            .where(eq(schema.chatRoomTable.id, reusable.id)).returning();
          roomChanged = true;
        }
      }
    }

    if (!existingRoom && lookup.orderId) {
      [existingRoom] = await tx.select().from(schema.chatRoomTable)
        .where(getChatRoomLookupCondition({ ...lookup, orderId: null })).for("update");

      if (existingRoom) {
        const [updatedRoom] = await tx
          .update(schema.chatRoomTable)
          .set({ orderId: lookup.orderId })
          .where(eq(schema.chatRoomTable.id, existingRoom.id))
          .returning();

        existingRoom = updatedRoom ?? existingRoom;
        roomChanged = true;
      }
    }

    if (existingRoom) {
      const room = await activateChatRoom(existingRoom);
      if (roomChanged) await publishChatRoom(tx, room.id);
      const fresh = (await tx.query.chatRoomTable.findFirst({
        where: eq(schema.chatRoomTable.id, room.id),
        with: { order: { columns: { orderStatus: true } } },
      }))!;
      const { order: associatedOrder, ...details } = fresh;
      return legacyChatRoom({ ...details, orderId: visibleChatOrder(associatedOrder) ? fresh.orderId : null });
    }

    const [newRoom] = await tx
      .insert(schema.chatRoomTable)
      .values(lookup)
      .returning();

    if (!newRoom) {
      throw new CustomError("Chat room could not be created", 500);
    }

    await publishChatRoom(tx, newRoom.id);
    return legacyChatRoom((await tx.query.chatRoomTable.findFirst({ where: eq(schema.chatRoomTable.id, newRoom.id) }))!);
  });
}

export async function getChatRoomById(chatRoomId: string, actor: ChatroomActor) {
  const access = await resolveChatroomAccess(actor);
  const room = await db.query.chatRoomTable.findFirst({
    with: {
      product: {
        columns: { refundWindowDays: false },
        extras: (products) => ({
          price: minimumVariantPrice(products.id).as("price"),
        }),
      },
      variant: true,
      order: { columns: { orderStatus: true } },
    },
    where: accessibleRoomCondition(chatRoomId, access),
  });
  if (!room) return room;
  const { order, ...details } = room;
  return legacyChatRoom({ ...details, orderId: visibleChatOrder(order) ? room.orderId : null });
}

/**
 * Sends a message in a chat room and marks previous messages from the other party as read.
 * This is performed in a transaction to ensure data integrity.
 *
 * @param chatRoomId The ID of the chat room.
 * @param senderType The type of the sender ('user', 'admin', or 'seller').
 * @param content The message content.
 * @returns The newly created chat message.
 */
type SendChatMessageInput = {
  // Internal multipart fingerprint includes file bytes, independent of upload URLs.
  requestFingerprint?: string;
  clientMessageId?: string;
  chatRoomId: string;
  senderType: schema.ChatMessage["senderType"];
  content?: string | null;
  replyToMessageId?: string | null;
  attachments?: Omit<
    schema.NewChatMessageAttachment,
    "chatMessageId" | "id" | "createdAt" | "updatedAt"
  >[];
};

export async function sendChatMessage(input: SendChatMessageInput & { actor: ChatroomActor }) {
  const access = await resolveChatroomAccess(input.actor);
  requireActorRole(input.senderType, access);
  const { message } = await writeChatMessage({ ...input, clientMessageId: undefined }, access, `${input.actor.kind}:${input.actor.id}`);
  return legacyChatMessage(message);
}

export async function sendSyncChatMessage(input: SendChatMessageInput & { actor: ChatroomActor }) {
  if (input.actor.kind !== "user") throw new CustomError("Chat synchronization is app-only", 403);
  const access = await resolveChatroomAccess(input.actor);
  requireActorRole(input.senderType, access);
  return writeChatMessage(input, access, `${input.actor.kind}:${input.actor.id}`);
}

export async function findChatMessageRetry(input: {
  actor: ChatroomActor; chatRoomId: string; clientMessageId: string; requestFingerprint: string;
}) {
  await assertChatroomUploadAccess(input.chatRoomId, input.actor);
  const existing = await db.query.chatMessageTable.findFirst({
    where: and(eq(schema.chatMessageTable.chatRoomId, input.chatRoomId),
      eq(schema.chatMessageTable.senderIdentity, `${input.actor.kind}:${input.actor.id}`),
      eq(schema.chatMessageTable.clientMessageId, input.clientMessageId)),
    with: { attachments: true },
  });
  if (!existing) return null;
  if (existing.requestFingerprint !== input.requestFingerprint) {
    throw new CustomError("clientMessageId was already used for different content or attachments", 409, "CLIENT_MESSAGE_ID_CONFLICT");
  }
  return canonicalChatMessage((await attachReplyQuotes(db, [existing]))[0]);
}

export async function sendAdminSyncChatMessage(input: Omit<SendChatMessageInput, "senderType"> & { actor: ChatroomActor; senderType?: "admin" | "seller" }) {
  if (input.actor.kind !== "account") throw new CustomError("Admin chat synchronization requires an account", 403);
  const access = await resolveChatroomAccess(input.actor);
  if (input.senderType) requireActorRole(input.senderType, access);
  return writeChatMessage({ ...input, senderType: access.senderType }, access, `account:${input.actor.id}`);
}

// Only server-generated workflows may use this entry point; HTTP services require an actor.
export async function sendSystemChatMessage(input: SendChatMessageInput) {
  return legacyChatMessage((await writeChatMessage({ ...input, clientMessageId: undefined }, { senderType: input.senderType }, `system:${input.senderType}`)).message);
}

async function writeChatMessage(
  { chatRoomId, content, attachments, clientMessageId, replyToMessageId, requestFingerprint: multipartFingerprint }: SendChatMessageInput,
  access: ChatroomAccess,
  senderIdentity: string,
) {
  const senderType = access.senderType;
  replyToMessageId = replyToMessageId?.toLowerCase() ?? null;
  const canonicalAttachments = (attachments ?? []).map((a) => ({
    url: a.url, name: a.name ?? null, mimeType: a.mimeType ?? null, size: a.size ?? null,
  }));
  const requestFingerprint = multipartFingerprint ?? createHash("sha256").update(JSON.stringify({ content: content ?? null, attachments: canonicalAttachments, ...(replyToMessageId ? { replyToMessageId } : {}) })).digest("hex");
  return db.transaction(async (tx) => {
    if (!content && canonicalAttachments.length === 0) throw new CustomError("Content and attachments cannot both be null", 400);
    const userId = await lockRoomFeed(tx, chatRoomId);
    const [room] = await tx.select().from(schema.chatRoomTable)
      .where(and(accessibleRoomCondition(chatRoomId, access), eq(schema.chatRoomTable.userId, userId))).for("update");
    if (!room) throw new CustomError("Chat room not found or not active", 404);
    if (clientMessageId) {
      const existing = await tx.query.chatMessageTable.findFirst({
        where: and(eq(schema.chatMessageTable.chatRoomId, chatRoomId), eq(schema.chatMessageTable.senderIdentity, senderIdentity), eq(schema.chatMessageTable.clientMessageId, clientMessageId)),
        with: { attachments: true },
      });
      if (existing) {
        if (existing.requestFingerprint !== requestFingerprint) throw new CustomError("clientMessageId was already used for different content or attachments", 409, "CLIENT_MESSAGE_ID_CONFLICT");
        return { message: canonicalChatMessage((await attachReplyQuotes(tx, [existing]))[0]), replayed: true };
      }
    }
    if (replyToMessageId) {
      const target = await tx.query.chatMessageTable.findFirst({ where: and(eq(schema.chatMessageTable.id, replyToMessageId), eq(schema.chatMessageTable.chatRoomId, chatRoomId)), with: { attachments: true } });
      if (!target || isDeletedChatMessage(target)) throw new CustomError("Reply target unavailable", 404, "CHAT_REPLY_TARGET_UNAVAILABLE");
    }
    const [message] = await tx.insert(schema.chatMessageTable).values({ chatRoomId, senderType, content, replyToMessageId: replyToMessageId ?? null, clientMessageId, senderIdentity, requestFingerprint }).returning();
    if (canonicalAttachments.length) await tx.insert(schema.chatMessageAttachmentTable).values(canonicalAttachments.map((a) => ({ ...a, chatMessageId: message.id })));
    const changed = await tx.update(schema.chatMessageTable)
      .set({ isRead: true, version: sql`${schema.chatMessageTable.version} + 1`, updatedAt: sql`${schema.chatMessageTable.updatedAt}` })
      .where(and(eq(schema.chatMessageTable.chatRoomId, chatRoomId), unreadSenderCondition(senderType), eq(schema.chatMessageTable.isRead, false))).returning();
    const canonical = canonicalChatMessage((await attachReplyQuotes(tx, [(await tx.query.chatMessageTable.findFirst({ where: eq(schema.chatMessageTable.id, message.id), with: { attachments: true } }))!]))[0]);
    await appendChatEvent(tx, room, "message.created", { message: canonical });
    await publishChatRead(tx, room, senderType, changed);
    await publishChatRoom(tx, chatRoomId);
    return { message: canonical, replayed: false };
  });
}

function unreadSenderCondition(reader: schema.ChatMessage["senderType"]) {
  // Preserve existing sender-role inequality for legacy/admin/system writes.
  return ne(schema.chatMessageTable.senderType, reader);
}

export interface GetChatHistoryParams {
  actor: ChatroomActor;
  chatRoomId: string;
  page?: number;
  limit?: number;
  startAt?: Date;
  endAt?: Date;
}

/**
 * Retrieves the message history for a chat room with pagination.
 *
 * @param params The chat room ID and pagination parameters.
 * @returns An object containing the messages array and pagination details.
 */
export async function getChatHistory({
  actor,
  chatRoomId,
  page = 1,
  limit = 20,
  startAt,
  endAt,
}: GetChatHistoryParams) {
  const access = await resolveChatroomAccess(actor);
  return db.transaction(async (tx) => {
    const [room] = await tx.select({ id: schema.chatRoomTable.id }).from(schema.chatRoomTable)
      .where(accessibleRoomCondition(chatRoomId, access)).for("share");
    if (!room) throw new CustomError("Chat room not found or not active", 404);
    const pagination = getPagination(page, limit);

    // Build the conditions for the query
    const whereClause = compactConditions([
      eq(schema.chatMessageTable.chatRoomId, chatRoomId),
      startAt ? gte(schema.chatMessageTable.createdAt, startAt) : undefined,
      endAt ? lte(schema.chatMessageTable.createdAt, endAt) : undefined,
    ]);

    // Query for total count of messages in the room
    const totalResult = await tx
      .select({ total: count() })
      .from(schema.chatMessageTable)
      .where(whereClause);

    const total = totalResult[0]?.total ?? 0;
    const totalPages = getTotalPages(total, pagination.limit);

    // Query for the paginated messages, sorted by most recent first
    const messages = await tx.query.chatMessageTable.findMany({
      where: whereClause,
      limit: pagination.limit,
      offset: pagination.offset,
      orderBy: (messages, { desc }) => [desc(messages.createdAt)],
      with: {
        attachments: true,
      },
    });

    return {
      messages: (await attachReplyQuotes(tx, messages)).map(canonicalChatMessage).map(legacyChatMessage),
      total,
      page: pagination.page,
      limit: pagination.limit,
      totalPages,
    };
  });
}

export async function getSyncChatHistory(input: GetChatHistoryParams & { before?: string; after?: string }) {
  if (input.actor.kind !== "user") throw new CustomError("Chat synchronization is app-only", 403);
  return getVersionedChatHistory(input);
}

export async function getAdminSyncChatHistory(input: GetChatHistoryParams & { before?: string; after?: string }) {
  if (input.actor.kind !== "account") throw new CustomError("Admin chat synchronization requires an account", 403);
  return getVersionedChatHistory(input);
}

type HistoryRow = schema.ChatMessage & {
  attachments: schema.ChatMessageAttachment[];
  cursorTimestamp: string;
};
const historyTimestamp = {
  cursorTimestamp:
    sql<string>`to_char(${schema.chatMessageTable.createdAt} at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.US"Z"')`.as(
      "cursor_timestamp",
    ),
};
function boundary(row: HistoryRow) {
  return encodeChatCursor({
    kind: "history",
    roomId: row.chatRoomId,
    id: row.id,
    timestamp: row.cursorTimestamp,
  });
}
async function historyWindow(
  tx: Parameters<Parameters<typeof db.transaction>[0]>[0],
  roomId: string,
  rows: HistoryRow[],
) {
  const oldest = rows[rows.length - 1],
    newest = rows[0];
  const [older, newer] = oldest
    ? await Promise.all([
        tx
          .select({ id: schema.chatMessageTable.id })
          .from(schema.chatMessageTable)
          .where(
            and(
              eq(schema.chatMessageTable.chatRoomId, roomId),
              sql`(${schema.chatMessageTable.createdAt}, ${schema.chatMessageTable.id}) < (${oldest.cursorTimestamp}::timestamptz, ${oldest.id}::uuid)`,
            ),
          )
          .limit(1),
        tx
          .select({ id: schema.chatMessageTable.id })
          .from(schema.chatMessageTable)
          .where(
            and(
              eq(schema.chatMessageTable.chatRoomId, roomId),
              sql`(${schema.chatMessageTable.createdAt}, ${schema.chatMessageTable.id}) > (${newest.cursorTimestamp}::timestamptz, ${newest.id}::uuid)`,
            ),
          )
          .limit(1),
      ])
    : [[], []];
  return {
    messages: (await attachReplyQuotes(tx, rows)).map(
      ({ cursorTimestamp, ...m }) => canonicalChatMessage(m),
    ),
    olderCursor: older.length ? boundary(oldest) : null,
    newerCursor: newer.length ? boundary(newest) : null,
    hasMoreOlder: !!older.length,
    hasMoreNewer: !!newer.length,
  };
}
async function getVersionedChatHistory({
  actor,
  chatRoomId,
  page,
  limit = 20,
  startAt,
  endAt,
  before,
  after,
}: GetChatHistoryParams & { before?: string; after?: string }) {
  const access = await resolveChatroomAccess(actor);
  if (
    (before && after) ||
    ((before || after) && (page !== undefined || startAt || endAt))
  )
    throw new CustomError(
      "Invalid history filters",
      400,
      "CHAT_HISTORY_CURSOR_INVALID",
    );
  const cursor =
    before || after
      ? decodeChatCursor((before || after)!, "history")
      : undefined;
  if (cursor && cursor.roomId !== chatRoomId)
    throw new CustomError(
      "History cursor belongs to another room",
      400,
      "CHAT_HISTORY_CURSOR_INVALID",
    );
  return db.transaction(async (tx) => {
    const [room] = await tx
      .select({ id: schema.chatRoomTable.id })
      .from(schema.chatRoomTable)
      .where(accessibleRoomCondition(chatRoomId, access))
      .for("share");
    if (!room) throw new CustomError("Chat room not found or not active", 404);
    const pagination = getPagination(page ?? 1, limit);
    const conditions = compactConditions([
      eq(schema.chatMessageTable.chatRoomId, chatRoomId),
      startAt ? gte(schema.chatMessageTable.createdAt, startAt) : undefined,
      endAt ? lte(schema.chatMessageTable.createdAt, endAt) : undefined,
      cursor
        ? after
          ? sql`(${schema.chatMessageTable.createdAt}, ${schema.chatMessageTable.id}) > (${cursor.timestamp}::timestamptz, ${cursor.id}::uuid)`
          : sql`(${schema.chatMessageTable.createdAt}, ${schema.chatMessageTable.id}) < (${cursor.timestamp}::timestamptz, ${cursor.id}::uuid)`
        : undefined,
    ]);
    const [{ total }] = await tx
      .select({ total: count() })
      .from(schema.chatMessageTable)
      .where(conditions);
    const rows = await tx.query.chatMessageTable.findMany({
      where: conditions,
      limit: pagination.limit + 1,
      offset: cursor ? 0 : pagination.offset,
      orderBy: (m, { asc, desc }) =>
        after ? [asc(m.createdAt), asc(m.id)] : [desc(m.createdAt), desc(m.id)],
      extras: historyTimestamp,
      with: { attachments: true },
    });
    const pageRows = rows.slice(0, pagination.limit);
    if (after) pageRows.reverse();
    const window = await historyWindow(tx, chatRoomId, pageRows);
    const filtered = !!(startAt || endAt);
    return {
      ...window,
      ...(filtered ? { olderCursor: null, newerCursor: null, hasMoreOlder: rows.length > pagination.limit, hasMoreNewer: pagination.page > 1 && pageRows.length > 0 } : {}),
      ...(cursor
        ? {}
        : {
            total,
            page: pagination.page,
            totalPages: getTotalPages(total, pagination.limit),
          }),
      limit: pagination.limit,
      hasMore: filtered ? rows.length > pagination.limit : window.hasMoreOlder,
      nextCursor: filtered ? null : window.olderCursor,
    };
  });
}

export async function getChatHistoryAround(input: {
  actor: ChatroomActor;
  chatRoomId: string;
  messageId: string;
  limit?: number;
}) {
  const access = await resolveChatroomAccess(input.actor);
  const limit = Math.max(1, Math.min(input.limit ?? 20, 50));
  return db.transaction(async (tx) => {
    const [room] = await tx
      .select({ id: schema.chatRoomTable.id })
      .from(schema.chatRoomTable)
      .where(accessibleRoomCondition(input.chatRoomId, access))
      .for("share");
    if (!room) throw new CustomError("Chat room not found or not active", 404);
    const target = await tx.query.chatMessageTable.findFirst({
      where: and(
        eq(schema.chatMessageTable.chatRoomId, input.chatRoomId),
        eq(schema.chatMessageTable.id, input.messageId),
      ),
      extras: historyTimestamp,
      with: { attachments: true },
    });
    if (!target)
      throw new CustomError(
        "Reply target unavailable",
        404,
        "CHAT_REPLY_TARGET_UNAVAILABLE",
      );
    const olderCount = Math.floor((limit - 1) / 2),
      newerCount = limit - 1 - olderCount;
    const [older, newer] = await Promise.all([
      olderCount
        ? tx.query.chatMessageTable.findMany({
            where: and(
              eq(schema.chatMessageTable.chatRoomId, input.chatRoomId),
              sql`(${schema.chatMessageTable.createdAt}, ${schema.chatMessageTable.id}) < (${target.cursorTimestamp}::timestamptz, ${target.id}::uuid)`,
            ),
            orderBy: (m, { desc }) => [desc(m.createdAt), desc(m.id)],
            limit: olderCount,
            extras: historyTimestamp,
            with: { attachments: true },
          })
        : [],
      newerCount
        ? tx.query.chatMessageTable.findMany({
            where: and(
              eq(schema.chatMessageTable.chatRoomId, input.chatRoomId),
              sql`(${schema.chatMessageTable.createdAt}, ${schema.chatMessageTable.id}) > (${target.cursorTimestamp}::timestamptz, ${target.id}::uuid)`,
            ),
            orderBy: (m, { asc }) => [asc(m.createdAt), asc(m.id)],
            limit: newerCount,
            extras: historyTimestamp,
            with: { attachments: true },
          })
        : [],
    ]);
    return {
      ...(await historyWindow(tx, input.chatRoomId, [
        ...newer.reverse(),
        target,
        ...older,
      ])),
      targetMessageId: target.id,
      limit,
    };
  });
}

/**
 * Marks all unread messages in a chat room as read for a specific reader.
 * Preserves existing behavior: mark messages from other sender roles as read.
 *
 * @param chatRoomId The ID of the chat room.
 * @param readerType The type of the entity reading the messages ('user', 'admin', or 'seller').
 * @returns A promise that resolves to an array of the updated messages.
 */
async function writeMessagesAsRead(
  chatRoomId: string,
  readerType: schema.ChatMessage["senderType"],
  actor: ChatroomActor,
) {
  const access = await resolveChatroomAccess(actor);
  requireActorRole(readerType, access);
  return db.transaction(async (tx) => {
    const userId = await lockRoomFeed(tx, chatRoomId);
    const [room] = await tx.select().from(schema.chatRoomTable)
      .where(and(accessibleRoomCondition(chatRoomId, access), eq(schema.chatRoomTable.userId, userId))).for("update");
    if (!room) throw new CustomError("Chat room not found or not active", 404);
    const messages = await tx.update(schema.chatMessageTable)
      .set({ isRead: true, version: sql`${schema.chatMessageTable.version} + 1`, updatedAt: sql`${schema.chatMessageTable.updatedAt}` })
      .where(and(eq(schema.chatMessageTable.chatRoomId, chatRoomId), unreadSenderCondition(access.senderType), eq(schema.chatMessageTable.isRead, false)))
      .returning();
    if (messages.length) {
      await publishChatRead(tx, room, readerType, messages);
      await publishChatRoom(tx, chatRoomId);
    }
    return (await attachReplyQuotes(tx, messages)).map(canonicalChatMessage);
  });
}

export async function markMessagesAsRead(chatRoomId: string, readerType: schema.ChatMessage["senderType"], actor: ChatroomActor) {
  return (await writeMessagesAsRead(chatRoomId, readerType, actor)).map(legacyChatMessage);
}

export async function markSyncMessagesAsRead(chatRoomId: string, actor: ChatroomActor) {
  if (actor.kind !== "user") throw new CustomError("Chat synchronization is app-only", 403);
  return writeMessagesAsRead(chatRoomId, "user", actor);
}

export async function markAdminSyncMessagesAsRead(chatRoomId: string, actor: ChatroomActor, readerType?: "admin" | "seller") {
  if (actor.kind !== "account") throw new CustomError("Admin chat synchronization requires an account", 403);
  const access = await resolveChatroomAccess(actor);
  if (readerType) requireActorRole(readerType, access);
  return writeMessagesAsRead(chatRoomId, access.senderType, actor);
}

export type ListSyncChatRoomsParams = {
  userId: string;
  page?: number;
  limit?: number;
  snapshot?: boolean;
  listSnapshot?: string;
};

export async function listSyncChatRooms({ userId, page = 1, limit = 20, snapshot, listSnapshot }: ListSyncChatRoomsParams) {
  await resolveChatroomAccess({ kind: "user", id: userId });
  const pagination = getPagination(page, limit);
  if (snapshot || listSnapshot) return listChatSnapshot(userId, pagination.page, pagination.limit, listSnapshot);
  return db.transaction(async (tx) => {
    await lockChatFeed(tx, userId);
    // Legacy clients continue to hide empty rooms.
    const [{ total }] = await tx.select({ total: count() }).from(schema.chatRoomTable).where(and(eq(schema.chatRoomTable.userId, userId), eq(schema.chatRoomTable.status, "active"), visibleChatRoomCondition()));
    const rooms = (await readChatSummaries(tx, userId, undefined, pagination)).map(({ accessVersion, ...room }) => room);
    return { rooms, total, page: pagination.page, limit: pagination.limit, totalPages: getTotalPages(total, pagination.limit), listState: await chatListState(tx, userId) };
  });
}

export type ListChatRoomsParams = {
  userId: string;
  page?: number;
  limit?: number;
};

export async function listChatRooms({
  userId,
  page = 1,
  limit = 20,
}: ListChatRoomsParams) {
  const pagination = getPagination(page, limit);
  const conditions: (SQL | undefined)[] = [];
  // Build the conditions for the query
  const access = await resolveChatroomAccess({ kind: "user", id: userId });
  conditions.push(access.condition);
  conditions.push(eq(schema.chatRoomTable.status, "active"));
  conditions.push(chatRoomHasMessagesCondition());

  // 1. Get the total count of chat rooms matching the criteria
  const totalResult = await db
    .select({ total: count() })
    .from(schema.chatRoomTable)
    .where(compactConditions(conditions));

  const total = totalResult[0].total;
  const totalPages = getTotalPages(total, pagination.limit);

  // 2. Get the paginated list of chat rooms
  // We order by the last message's timestamp (prioritizing rooms with messages), then by room creation date.
  const roomsData = await db.query.chatRoomTable.findMany({
    where: compactConditions(conditions),
    orderBy: (chatRooms, { desc }) => [
      sql`(SELECT cm.created_at FROM ${schema.chatMessageTable} cm
           WHERE cm.chat_room_id = ${chatRooms.id}
           ORDER BY cm.created_at DESC LIMIT 1) DESC NULLS LAST`,
      desc(chatRooms.createdAt),
    ],
    limit: pagination.limit,
    offset: pagination.offset,
    with: {
      product: {
        columns: {
          id: true,
          name: true,
          images: true,
        },
        extras: (products) => ({
          price: minimumVariantPrice(products.id, true).as("price"),
        }),
      },
      variant: {
        columns: {
          name: true,
          optionValues: true,
          images: true,
        },
      },
      order: {
        with: {
          items: true,
          deliveries: true,
        },
      },
    },
    extras: {
      unreadCount: sql<number>`(
        SELECT count(*)
        FROM ${schema.chatMessageTable} cm
        WHERE cm.chat_room_id = ${schema.chatRoomTable.id}
        AND cm.is_read = false
        AND cm.sender_type != 'user'
      )`.as("unread_count"),
      lastMessageId: sql<string>`(
        SELECT cm.id
        FROM ${schema.chatMessageTable} cm
        WHERE cm.chat_room_id = ${schema.chatRoomTable.id}
        ORDER BY cm.created_at DESC
        LIMIT 1
      )`.as("last_message_id"),
    },
  });

  const lastMessageIds = roomsData
    .map((r) => r.lastMessageId)
    .filter((id): id is string => !!id);

  const lastMessagesMap = new Map<
    string,
    schema.ChatMessage & { attachments: schema.ChatMessageAttachment[] | null }
  >();
  if (lastMessageIds.length > 0) {
    const messages = await db.query.chatMessageTable.findMany({
      where: inArray(schema.chatMessageTable.id, lastMessageIds),
      with: {
        attachments: true,
      },
    });
    (await attachReplyQuotes(db, messages)).forEach((m) => lastMessagesMap.set(m.id, m));
  }

  const rooms = roomsData.map((room) => {
    const {
      unreadCount,
      lastMessageId,
      order: storedOrder,
      product: roomProduct,
      variant,
      ...rest
    } = room;

    const order = visibleChatOrder(storedOrder);
    let delivery = null;
    if (order && room.productId && room.productVariantId) {
      const item = order.items.find(
        (i) =>
          i.productId === room.productId &&
          i.productVariantId === room.productVariantId,
      );
      if (item?.deliveryId) {
        delivery = order.deliveries.find((d) => d.id === item.deliveryId);
      }
    }

    const lastMessage = lastMessageId
      ? lastMessagesMap.get(lastMessageId)
      : null;
    const product = roomProduct
      ? {
          ...roomProduct,
          variantName: getVariantDisplayName(variant),
          variantImage: variant?.images?.[0] ?? null,
        }
      : roomProduct;

    return {
      ...legacyChatRoom(rest),
      orderId: order?.id ?? null,
      product,
      totalUnread: Number(unreadCount),
      lastMessage: lastMessage ? legacyChatMessage(canonicalChatMessage(lastMessage)) : null,
      order: order
        ? {
            id: order.id,
            orderStatus: order.orderStatus,
            merchantTradeNo: order.merchantTradeNo,
            totalAmount: order.totalAmount,
            discountCoin: order.discountCoin,
            delivery: delivery
              ? {
                  id: delivery.id,
                  merchantTradeNo: delivery.merchantTradeNo,
                  LogisticsType: delivery.LogisticsType,
                  LogisticsSubType: delivery.LogisticsSubType,
                  status: delivery.status,
                  RtnCode: delivery.RtnCode,
                  RtnMsg: delivery.RtnMsg,
                }
              : null,
          }
        : null,
    };
  });

  return {
    rooms,
    total,
    page: pagination.page,
    limit: pagination.limit,
    totalPages,
  };
}

export type ListAdminChatRoomsParams = {
  accountId: string;
  productId?: string;
  productVariantId?: string;
  status?: schema.ChatRoom["status"];
  page?: number;
  limit?: number;
  supportOnly?: boolean;
};

export async function listAdminChatRooms({
  accountId,
  productId,
  productVariantId,
  status,
  page = 1,
  limit = 20,
  supportOnly = false,
}: ListAdminChatRoomsParams) {
  const pagination = getPagination(page, limit);
  const conditions: (SQL | undefined)[] = [];
  // Build the conditions for the query

  const access = await resolveChatroomAccess({ kind: "account", id: accountId });
  const isAdmin = access.senderType === "admin";
  conditions.push(access.condition);
  if (isAdmin && supportOnly) {
    conditions.push(isNull(schema.chatRoomTable.accountId));
    conditions.push(isNull(schema.chatRoomTable.productId));
  }
  if (productId && !supportOnly) {
    conditions.push(eq(schema.chatRoomTable.productId, productId));
  }
  if (productVariantId && !supportOnly) {
    conditions.push(eq(schema.chatRoomTable.productVariantId, productVariantId));
  }
  if (status) {
    conditions.push(eq(schema.chatRoomTable.status, status));
  }
  conditions.push(chatRoomHasMessagesCondition());

  // 1. Get the total count of chat rooms matching the criteria
  const totalResult = await db
    .select({ total: count() })
    .from(schema.chatRoomTable)
    .where(compactConditions(conditions));

  const total = totalResult[0].total;
  const totalPages = getTotalPages(total, pagination.limit);

  // 2. Get the paginated list of chat rooms
  // We order by the last message's timestamp (prioritizing rooms with messages), then by room creation date.
  const roomsData = await db.query.chatRoomTable.findMany({
    where: compactConditions(conditions),
    orderBy: (chatRooms, { desc }) => [
      sql`(SELECT cm.created_at FROM ${schema.chatMessageTable} cm
           WHERE cm.chat_room_id = ${chatRooms.id}
           ORDER BY cm.created_at DESC LIMIT 1) DESC NULLS LAST`,
      desc(chatRooms.createdAt),
    ],
    limit: pagination.limit,
    offset: pagination.offset,
    with: {
      product: {
        columns: {
          id: true,
          name: true,
          images: true,
        },
        extras: (products) => ({
          price: minimumVariantPrice(products.id).as("price"),
        }),
      },
      variant: {
        columns: {
          name: true,
          optionValues: true,
          images: true,
        },
      },
      user: {
        columns: {
          id: true,
          name: true,
          email: true,
        },
      },
      order: {
        with: {
          items: true,
          deliveries: true,
        },
      },
    },
    extras: {
      unreadCount: sql<number>`(
        SELECT count(*)
        FROM ${schema.chatMessageTable} cm
        WHERE cm.chat_room_id = ${schema.chatRoomTable.id}
        AND cm.is_read = false
        AND cm.sender_type = 'user'
      )`.as("unread_count"),
      lastMessageId: sql<string>`(
        SELECT cm.id
        FROM ${schema.chatMessageTable} cm
        WHERE cm.chat_room_id = ${schema.chatRoomTable.id}
        ORDER BY cm.created_at DESC
        LIMIT 1
      )`.as("last_message_id"),
    },
  });

  const lastMessageIds = roomsData
    .map((r) => r.lastMessageId)
    .filter((id): id is string => !!id);

  const lastMessagesMap = new Map<
    string,
    schema.ChatMessage & { attachments: schema.ChatMessageAttachment[] | null }
  >();
  if (lastMessageIds.length > 0) {
    const messages = await db.query.chatMessageTable.findMany({
      where: inArray(schema.chatMessageTable.id, lastMessageIds),
      with: {
        attachments: true,
      },
    });
    (await attachReplyQuotes(db, messages)).forEach((m) => lastMessagesMap.set(m.id, m));
  }

  const rooms = roomsData.map((room) => {
    const {
      unreadCount,
      lastMessageId,
      order: storedOrder,
      product: roomProduct,
      variant,
      ...rest
    } = room;

    const order = visibleChatOrder(storedOrder);
    let delivery = null;
    if (order && room.productId && room.productVariantId) {
      const item = order.items.find(
        (i) =>
          i.productId === room.productId &&
          i.productVariantId === room.productVariantId,
      );
      if (item?.deliveryId) {
        delivery = order.deliveries.find((d) => d.id === item.deliveryId);
      }
    }

    const lastMessage = lastMessageId
      ? lastMessagesMap.get(lastMessageId)
      : null;
    const product = roomProduct
      ? {
          ...roomProduct,
          variantName: getVariantDisplayName(variant),
          variantImage: variant?.images?.[0] ?? null,
        }
      : roomProduct;

    return {
      ...legacyChatRoom(rest),
      orderId: order?.id ?? null,
      product,
      totalUnread: Number(unreadCount),
      lastMessage: lastMessage ? legacyChatMessage(canonicalChatMessage(lastMessage)) : null,
      order: order
        ? {
            id: order.id,
            orderStatus: order.orderStatus,
            merchantTradeNo: order.merchantTradeNo,
            totalAmount: order.totalAmount,
            discountCoin: order.discountCoin,
            delivery: delivery
              ? {
                  id: delivery.id,
                  merchantTradeNo: delivery.merchantTradeNo,
                  LogisticsType: delivery.LogisticsType,
                  LogisticsSubType: delivery.LogisticsSubType,
                  status: delivery.status,
                  RtnCode: delivery.RtnCode,
                  RtnMsg: delivery.RtnMsg,
                }
              : null,
          }
        : null,
    };
  });

  return {
    rooms,
    total,
    page: pagination.page,
    limit: pagination.limit,
    totalPages,
  };
}
