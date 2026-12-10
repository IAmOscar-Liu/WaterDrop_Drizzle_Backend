# Complete FE implementation reference

Updated 2026-12-10. Audience: an AI implementing the seller/admin web frontend. Scope: account avatar create/update, product/ad multipart saves, chat attachments, replies, text editing, soft deletion and their admin chat synchronization requirements. The backend APIs already exist. Implement against this contract; do not invent fields or change backend business rules. The [short FE guide](FE_API_GUIDE.md) is the non-code overview.

## 1. Shared transport and compatibility

All paths in this document are seller/admin endpoints. Use the existing account session and `Authorization: Bearer <access token>` for protected routes; seller registration remains public. Swagger at `/api-docs` contains request/response schemas for `/api/admin/**`.

REST success is `{ "success": true, "data": ... }`. Failures use the existing shared API error envelope; inspect the HTTP status, stable `code`, optional `fieldErrors`, `requestId` and `Retry-After`. Do not assume `message` is always a string or parse it to determine business behavior.

Multipart requests contain:

- Exactly one text field `payload`, containing a serialized JSON object.
- One or more binary parts named **`files`**, as allowed below. Do not rename them `files[]`.
- The existing bearer header for protected routes (registration is public). Product/ad multipart saves additionally require `Idempotency-Key: <UUID>`.

Let the browser set Content-Type and its multipart boundary. Build fresh FormData on every retry. Keep local File objects until success or explicit cancellation. For account avatars, product images, advertisement videos and chat media, create local previews with `URL.createObjectURL(file)` before Submit; selecting a file must not upload it. Keep each preview URL stable while its file is selected rather than recreating it on every render. Call `URL.revokeObjectURL(url)` when a preview is removed/replaced or its component unmounts, after it is no longer displayed. Submit the original File in FormData; never submit `blob:` preview URLs as saved image/video URLs.

| Operation | Multipart endpoint | New files | Size limits |
| --- | --- | --- | --- |
| Account registration | `POST /api/admin/account/register` | Exactly 1 avatar | 10 MiB/image; 64 KiB payload |
| Employee creation | `POST /api/admin/account/sub-account` | Exactly 1 avatar | Same as registration |
| Account update | `PUT /api/admin/account/update` | Exactly 1 avatar | Same as registration |
| Product create | `POST /api/admin/product/create-with-images` | 1–20 images | 10 MiB/image; 50 MiB whole request; 1 MiB payload |
| Product update | `PUT /api/admin/product/:id/with-images` | 1–20 images | Same as create |
| Ad create | `POST /api/admin/advertisement/create-with-video` | Exactly 1 video | 50 MiB whole request; 64 KiB payload |
| Ad update | `PUT /api/admin/advertisement/:id/with-video` | Exactly 1 video | Same as create |
| Chat send | `POST /api/admin/chatroom/sync/message/:chatRoomId/attachments` | 1–20 supported files | 50 MiB combined file bytes; 64 KiB payload |

MiB means 1,048,576 bytes. Product/ad whole-request limits include multipart framing and JSON; leave room for overhead. Chat's combined-file limit excludes framing/payload. Empty files and unsupported or mismatched file content are rejected. Signature checking identifies container/type, not full playback or document safety.

When no new files are uploaded, keep these existing JSON routes:

| Action | Existing JSON endpoint |
| --- | --- |
| Register seller / create employee / update account | Same account paths above with ordinary JSON bodies |
| Create product | `POST /api/admin/product/create` |
| Update product | `PUT /api/admin/product/:id` |
| Create advertisement using a saved video URL | `POST /api/admin/advertisement/create` |
| Edit advertisement text or saved video URL | `PUT /api/admin/advertisement/:id` |
| Send text-only message | `POST /api/admin/chatroom/sync/message/:chatRoomId` |

Existing JSON fields/validation remain unchanged. No new retry header is required by these JSON routes. Use the existing shared authentication refresh behavior; multipart bodies must be rebuilt/cloned before an automatic authentication retry.

## 2. Product multipart creation and update

### Permissions and business fields

Sellers may create/update their own products; platform admins may manage products across sellers. Employees cannot. Updates require an existing non-deleted product. Sellers cannot transfer product ownership.

Payload fields:

| Field | Type and behavior |
| --- | --- |
| `fileIds` | Required array of 1–20 unique UUIDs, one per files part in the same order |
| `sellerId` | UUID; required on create; optional on update under existing ownership rules |
| `name` | Nonempty string; required on create; existing product-name validation applies |
| `description` | Nonempty string; required on create |
| `avatar` | ImageInput or null; omitted on update retains cover, null clears it |
| `images` | ImageInput[] or null; omitted retains list, [] clears it, null clears it to null |
| `type` | Optional `normal`, `refrigeration` or `virtual` |
| `status` | Optional `active` or `inactive` |
| `allowHomeDelivery` | Optional boolean |
| `categoryIds` | Optional UUID[]; supplied list replaces category associations, [] clears them |
| `metadata` | Optional object or null |
| `variants` | Required nonempty array on create; optional on update; see below |

`ImageInput` is either an existing HTTP(S) URL string or `{ "fileId": "<UUID>" }`. Preserve supplied order. Every uploaded file ID must be referenced by the cover, product images or variant images. Unknown references, duplicate file IDs, file-count mismatch and unused uploads return 400. One file ID can be reused in multiple positions; it uploads only once.

There is **no total stored-image count cap after update**. Twenty means twenty NEW uploaded files per request. Retained URL strings and reordering/removal do not consume that upload count.

Variant fields:

| Field | Type and behavior |
| --- | --- |
| `id` | Existing variant UUID on update; omit for a new variant; not accepted on create |
| `name` | Optional string/null; unnamed default variant follows existing simple-product mode |
| `sku` | Optional string/null |
| `price` | Nonnegative number; required for every new variant |
| `stock` | Nonnegative integer; required for every new variant; cannot be below reserved quantity |
| `optionValues` | Object; defaults to {} on create; required when adding a new variant through update |
| `images` | ImageInput[]/null with the same omission/replacement semantics as product images |
| `refundWindowHours` | Optional integer 0–87,600,000, or null; variant-level only |
| `sortOrder` | Optional nonnegative integer |
| `status` | Optional `active` or `inactive` |
| `metadata` | Optional object/null |

Use one active unnamed default variant or at least two active named variants. Updates with a variant ID change that row; omitted variants are retained, not deleted. Existing name/mode, stock, category and refund rules still apply. Root refundWindowHours/refundWindowDays and variant refundWindowDays are rejected. Unknown multipart payload fields are rejected.

Product names have a maximum of 50 ECPay length units: each UTF-16 code unit above 255 counts as two; other code units count as one. This is not a 50-code-point limit. The server also rejects characters matching this expression:

```text
[\^'`!@#%&*+\\"<>|_\[\]‘”]
```

Create payload example (placeholder strings stand for UUIDs):

```json
{
  "sellerId": "<seller UUID>",
  "name": "測試商品",
  "description": "商品說明",
  "fileIds": ["<A UUID>", "<B UUID>"],
  "avatar": { "fileId": "<A UUID>" },
  "images": [{ "fileId": "<A UUID>" }, { "fileId": "<B UUID>" }],
  "variants": [{
    "price": 100,
    "stock": 20,
    "optionValues": {},
    "images": [{ "fileId": "<B UUID>" }]
  }]
}
```

Append file A then file B as repeated files parts. For update, send only changed product fields plus fileIds. Example:

```json
{
  "fileIds": ["<new UUID>"],
  "images": ["https://storage.example/retained.png", { "fileId": "<new UUID>" }],
  "variants": [{
    "id": "<existing variant UUID>",
    "images": [{ "fileId": "<new UUID>" }]
  }]
}
```

Do not send only newly added URLs in a supplied image list: send the entire desired list including retained images. Apply the returned product to FE state after success.

Success `data` uses the existing `ProductWithRelations` shape, with the final cover/product/variant URLs and category/variant relations. The server allocates the product UUID before uploading directly to `images/product/<productId>/<fileUuid>.<detectedExtension>`. No form_uuid, temporary R2 folder or copy/move call is involved.

Removing a previously committed image reference does not physically delete the object. Existing product-name folders and URLs remain untouched. Product multipart accepts image content only, not documents/videos.

## 3. Advertisement multipart creation and update

Only the product's seller or a platform admin may create/update an advertisement; employees cannot. There is one video_url per advertisement, so no fileIds mapping is needed.

Create payload requires productId (UUID) and title (nonempty string); description is optional string/null:

```json
{ "productId": "<product UUID>", "title": "新品介紹", "description": "廣告影片" }
```

Update payload contains optional title and description. `{}` is valid for video-only replacement. Omitted fields stay unchanged, description=null clears it, and title cannot be blank or null. Do not send video_url, productId on update, status, budgets, lifecycle fields, form_uuid or fileIds; unknown fields are rejected.

The server allocates an advertisement UUID before uploading directly to `videos/advertisement/<advertisementId>/<fileUuid>.<detectedExtension>`. Accept video content only. Use a playback-compatible format such as MP4.

A product may have only one non-archived advertisement. Archive its current ad before creating a replacement. The server assigns replacementOfAdvertisementId according to the existing rule. Creation initializes the ordinary paused/zero-balance stats and existing funding-account records atomically. Video replacement preserves status, balances, funding records and lifecycle metadata, including the existing policy permitting creative edits of archived ads. These endpoints do not activate, fund, withdraw, transfer or financially close an ad.

Success `data` is the existing advertisement row: id, productId, title, description, final video_url, createdAt, updatedAt, archivedAt, archiveGraceEndsAt, financiallyClosedAt and replacementOfAdvertisementId. Stats/product/financial relations are not nested in this write response. Keep earlier committed video objects when replacing a URL.

## 4. Product/ad submission identity and failure handling

Generate one UUID `Idempotency-Key` for a submission. Reuse the key and original logical payload/ordered file bytes on retry. Product retries also retain original fileIds. A genuinely new save gets a new key.

Keys are scoped to the authenticated account and feature. Changed input or a different operation/target with the same retained key returns `409 IDEMPOTENCY_KEY_CONFLICT`; an incomplete conflicting record can return `409 IDEMPOTENCY_IN_PROGRESS`. Concurrent identical create attempts produce one entity. Identical update retries do not repeat a write; the response returns the current entity.

Retry records follow `IDEMPOTENCY_KEY_RETENTION_DAYS`, default three days. After record expiry, inspect whether the original save succeeded before submitting again. Do not generate a new key solely because a response was lost.

Known failed writes/partial uploads and retry losers clean only their attempt's new unused objects. A commit whose outcome cannot be established may retain an object; do not assume an HTTP failure proves the entity was never saved. Retry the same submission rather than creating another entity. Earlier committed assets remain stored.

Browser request pattern:

```js
// Persist these in the pending submission state until confirmed/cancelled.
const submissionId = crypto.randomUUID();
function makeBody(payload, files) {
  const body = new FormData();
  body.append('payload', JSON.stringify(payload));
  files.forEach(file => body.append('files', file, file.name));
  return body;
}
const response = await fetch(endpoint, {
  method, // POST for create, PUT for update
  headers: {
    Authorization: `Bearer ${token}`,
    'Idempotency-Key': submissionId,
  },
  body: makeBody(payload, selectedFiles),
});
```

## 5. Admin chat access, messages and attachment sends

Platform admins can access all active rooms, including general support. Sellers can access rooms assigned to them; employees use their active parent seller's scope. Unknown, inactive or inaccessible rooms return 404. General platform support rooms are not visible to sellers/employees.

Use the sync JSON send for text-only messages. New sends should always include a fresh clientMessageId, even where the JSON schema makes it optional:

```json
{
  "clientMessageId": "<message UUID>",
  "content": "回覆內容\n第二行",
  "replyToMessageId": "<optional original-message UUID>"
}
```

For attachments, use the sync multipart send. Its payload has:

| Field | Rule |
| --- | --- |
| `clientMessageId` | Required UUID; stable across retries |
| `content` | Optional string/null; max 10,000 characters in multipart payload |
| `replyToMessageId` | Optional UUID/null; saved original in the same room |
| `senderType` | Optional admin/seller; normally omit; if supplied it must match the authenticated role |

Employees speak as seller. Server-generated role/identity cannot be overridden. Do not supply attachment URLs/paths, a replyTo snapshot, fileIds or form_uuid in multipart payloads. Files-only messages are valid. JSON sends need non-whitespace content or existing attachment references.

Accepted documents:

| Extension | Canonical MIME |
| --- | --- |
| pdf | application/pdf |
| txt | text/plain; UTF-8 plain text required |
| xls | application/vnd.ms-excel |
| xlsx | application/vnd.openxmlformats-officedocument.spreadsheetml.sheet |
| doc | application/msword |
| docx | application/vnd.openxmlformats-officedocument.wordprocessingml.document |

Images/videos are also supported. The server determines public R2 chat paths and returns attachment metadata; attachment order matches file part order. Document responses preserve safe original filenames and use Content-Disposition for downloads. Attachments are shaped as `{id,url,name,mimeType,size}`, with size in bytes and optional metadata fields nullable.

```js
const body = new FormData();
body.append('payload', JSON.stringify({
  clientMessageId, // once per new message; reuse on retry
  content: caption || null,
  ...(replyToMessageId ? { replyToMessageId } : {}),
}));
files.forEach(file => body.append('files', file, file.name));
await fetch(`/api/admin/chatroom/sync/message/${roomId}/attachments`, {
  method: 'POST', headers: { Authorization: `Bearer ${token}` }, body,
});
```

Chat uses clientMessageId inside payload, not an Idempotency-Key header. It is scoped to room + exact account, not just sender role. Keep original content/reply/ordered file bytes and names on retry. Identical retries return the current message, including subsequent edits/deletion, without duplicate messages, events or pushes. Changed input returns `409 CLIENT_MESSAGE_ID_CONFLICT`. Do not fall back to a JSON attachment send after an ambiguous multipart failure; retry the original request identity.

New seller/admin sends preserve existing admin live events and the existing user-facing push behavior. FE receives the saved canonical message directly in `data`, not `data.message`.

Canonical message shape:

```json
{
  "id": "<message UUID>",
  "chatRoomId": "<room UUID>",
  "senderType": "seller",
  "content": "訊息內容",
  "clientMessageId": "<UUID or null>",
  "version": 3,
  "isRead": false,
  "attachments": [],
  "createdAt": "2026-12-10T01:00:00.000Z",
  "updatedAt": "2026-12-10T01:09:00.000Z",
  "editedAt": "2026-12-10T01:09:00.000Z",
  "deletedAt": null,
  "isOwn": true,
  "isEdited": true,
  "isDeleted": false,
  "mutationWindowMinutes": 15,
  "mutationExpiresAt": "2026-12-10T01:15:00.000Z",
  "replyToMessageId": null,
  "replyTo": null
}
```

Keep server versions and timestamps; do not synthesize canonical versions. Storage URLs remain public. FE can download/open documents without adding the API bearer token to public storage requests; image/video rendering and document cards should use MIME and attachment metadata.

## 6. Replies and original-message navigation

Only a saved, visible, non-deleted message in the same active room can be a new reply target. Omitted/null replyToMessageId is an ordinary message. Keep the pending send's reply target fixed across retries; do not attach it to whichever reply the composer later selects.

The server includes a one-level quote:

```json
{
  "replyToMessageId": "<original UUID>",
  "replyTo": {
    "id": "<original UUID>",
    "senderType": "user",
    "contentPreview": "原文摘要\n保留換行",
    "attachmentCount": 1,
    "attachmentKind": "file",
    "available": true,
    "isDeleted": false,
    "version": 2
  }
}
```

contentPreview is at most 200 Unicode code points. attachmentKind is image/video/file/null. Render a type label when the original has attachments but no text. Do not recursively render the original's own quote. Older payloads may lack quote fields; treat missing fields as null without wiping a newer stored quote during a partial read patch.

Clicking an available quote calls `GET /api/admin/chatroom/sync/history/:chatRoomId/around/:messageId?limit=20`. Limit defaults to 20, range 1–50. Success data:

```json
{
  "targetMessageId": "<original UUID>",
  "limit": 20,
  "messages": [],
  "olderCursor": "<opaque token or null>",
  "newerCursor": "<opaque token or null>",
  "hasMoreOlder": true,
  "hasMoreNewer": true
}
```

Messages are newest-first by (createdAt,id), include the target, and number at most limit; a side lacking neighbors is not filled by fetching all intervening history. Fetching history does not mark it read. Keep this bounded context separate from the latest-message view. Highlight the target and offer “回到最新訊息”. Do not mark an entire room read while viewing old context.

For both history directions use `GET /api/admin/chatroom/sync/history/:chatRoomId`:

- `before=olderCursor`: next older page; `after=newerCursor`: next newer page. Both return newest-first and exclude the cursor's boundary message.
- before/after are mutually exclusive and cannot combine with page/startAt/endAt.
- General history limit is 1–100, default 20. Around has the separate 1–50 limit.
- Responses include olderCursor/newerCursor/hasMoreOlder/hasMoreNewer. nextCursor remains the older-direction alias, alongside existing hasMore.
- Preserve opaque cursors verbatim; never generate or decode them in FE. Ordering preserves server timestamp precision.
- Offset/date-filter requests use total/page/totalPages; cursor responses omit those fields. Date-filtered responses have null history cursors.

`404 CHAT_REPLY_TARGET_UNAVAILABLE` on send must keep the draft and require choosing a valid target or explicitly cancelling the reply. Never silently resend it as an ordinary message.

## 7. Editing, soft deletion and exact ownership

| Action | Sync endpoint | JSON body |
| --- | --- | --- |
| Edit | `PATCH /api/admin/chatroom/sync/message/:chatRoomId/:messageId` | Required content (string/null, max 10,000 chars); optional positive integer expectedVersion |
| Delete | `DELETE /api/admin/chatroom/sync/message/:chatRoomId/:messageId` | Empty body, or optional positive integer expectedVersion |

Edit example: `{ "content": "更新後的訊息", "expectedVersion": 3 }`. Delete example: `{ "expectedVersion": 3 }`. Both return the canonical message in data.

Only the exact original account author may mutate a message. A seller and an employee both using senderType=seller cannot modify each other's messages. Admins cannot change another author or an automated message. Older account messages without exact author identity cannot be modified.

**Ownership field:** every full message includes required boolean `isOwn`, computed for the currently authenticated exact account. It is available in sync/legacy history, history-around, JSON/multipart send responses (including idempotent retries), read responses containing full messages, edit/delete responses, list/room lastMessage, and SSE message.created / chatroom.updated.changedMessage / room.lastMessage, including replay. Partial messages.read patches and reply quote previews do not carry ownership; preserve the existing message's isOwn when merging those patches.

Seller A and employee B can access the same room and both send senderType=seller. A's message has isOwn=true for A and false for B; B's message has the inverse. Platform admins cannot edit other accounts' messages. Unknown legacy account authors and automated messages have isOwn=false. Ownership is still true for the author after expiry or deletion: show actions only when isOwn===true AND !isDeleted AND the server-supplied mutation window allows them. There are no canEdit/canDelete fields. Missing isOwn from an older backend must not enable FE mutation controls; remove the browser-only ownership registry once the target backend supports the field.

This field is response-only, never a request field. It reveals neither internal senderIdentity nor author account IDs. The server projects it separately for each REST/SSE recipient; shared event payloads never persist a viewer-specific value. Cache messages/checkpoints by authenticated account and clear them on account switch, even between accounts in the same seller group. Backend author/window validation, including CHAT_MESSAGE_NOT_OWNER, remains authoritative. No schema migration or author backfill is needed; unknown legacy authors remain unknown.

The server supplies mutationWindowMinutes and mutationExpiresAt on sends/history/summaries/mutations/replays. Local configuration is 15 minutes from original createdAt. updatedAt and editedAt do not renew the deadline; read receipts do not extend it. Hide actions at/after expiry and let the server enforce its own clock. There is no independent FE environment variable for this window.

- mutationWindowMinutes=null means unlimited; mutationExpiresAt is null for unlimited/deleted messages.
- A zero window disables mutations. Missing policy fields from an older backend should not enable unrestricted mutation controls.
- Every edit preserves createdAt/timeline position. Read receipts may advance version while preserving updatedAt.
- expectedVersion is optional but recommended with sync data. A 409 version conflict requires refreshing/reconciling the row; do not blindly overwrite a newer version.

Editing changes text/caption only; attachments and reply target cannot be replaced. Empty/null text is accepted only if attachments remain. A deleted message cannot be edited; repeated deletion succeeds only within the configured window.

Show 已修改 in blue when isEdited/editedAt indicates a non-deleted edit. For isDeleted, show 此訊息已刪除 and remove text, attachment, download, copy, reply and mutation actions. Public representations have null content, empty attachments and no quote on the deleted message itself. Stored data and public R2 objects are retained; deletion does not revoke previously known file URLs. There is no restore endpoint.

Replies referencing a deleted original retain their references but show replyTo.available=false and replyTo.isDeleted=true, with no original content/files. Display 原訊息已刪除 and disable quote navigation. Other unavailable originals show 原訊息無法顯示. Compare replyTo.version so a stale quote cannot overwrite a newer edited/deleted quote.

Apply optimistic edits/deletion as overlays separate from canonical state. Update loaded quotes and the last-message preview too. On success reconcile by ID/version; on failure roll back only that pending overlay, preserving intervening messages/receipts. If SSE confirmed the mutation before a lost HTTP response, retain the confirmation. Do not refetch/reset the entire room or discard pages/scroll position for a normal mutation.

If editing uses the existing composer, preserve the unsent text/selection, chosen local files and reply target separately in memory. Restore on Cancel/success; retain failed edits for retry. Keep native browser partial selection/copy. Preserve actual newlines in content; handle Enter/Shift+Enter according to the existing composer convention, without sending during Chinese IME composition.

## 8. Admin chat live synchronization

Reuse an existing compliant admin chat stream. If introducing one, use one stream per signed-in browser session/tab covering all accessible rooms, not one per room:

`GET /api/admin/chatroom/events` with bearer header, Accept:text/event-stream and optional Last-Event-ID checkpoint. Native EventSource cannot supply the bearer header; use a header-capable fetch SSE transport. Install handlers before bootstrap REST. Keep tokens out of URL query strings.

On `stream.ready` (schemaVersion=1, cursor), load the list/open-room history. Ready has no durable id. A fresh cursor is the committed head; reconnect with the last successfully applied durable event id to replay strictly after that checkpoint. Keep checkpoints isolated by account/role/seller scope and clear them on logout/account switch.

| Event | Payload/action |
| --- | --- |
| message.created | Canonical message; merge by ID/version and reconcile a pending send using clientMessageId |
| messages.read | readerType, readAt and messages:[{id,version,isRead:true}]; apply partial patches without dropping content/attachments/quotes |
| chatroom.updated | Canonical room and listState; optional changedMessage is a canonical edited/deleted message to upsert in place |
| chatroom.removed | roomVersion, access_revoked reason and listState; remove/invalidate room and retain revision to prevent stale REST resurrection |
| stream.reset | Discard chat checkpoints/snapshots/caches and bootstrap from a fresh connection; auth_expired requires token refresh first |

Normal edits/deletes use chatroom.updated.changedMessage, not stream.reset. Patching an older message must not create a new arrival, change its timeline order or insert an unloaded historical row into the latest window. Update loaded references to that original by quote version. Genuine access/journal/retention resets still require full resync.

Compare message, room and list versions separately. Apply newer versions; ignore equal/stale versions. Keep read-patch versions for messages not yet loaded, or mark their cached history dirty. Preserve stream order and opaque checkpoints. REST responses arriving after SSE must not overwrite newer state.

List: `GET /api/admin/chatroom/sync/list`, data={rooms,page,limit,total,totalPages,listState,listSnapshot,listSnapshotExpiresAt}. Supported query fields: page (default 1, max 1,000,000), limit (default 20, 1–100), optional productId/productVariantId UUIDs, supportOnly string true/false, snapshot string true/false and opaque listSnapshot. supportOnly=true is platform-admin-only and cannot combine with product filters. Do not supply sellerId/accountId/userId/status/search. Authorization determines scope.

Only active nonempty rooms are listed. An accessible empty room's first message still arrives on the stream. Rooms expose id/version/lastActivityAt/listVisible, canonical lastMessage, existing user/product/variant/order/delivery summaries and totalUnread. Product/order/delivery may be null. totalUnread counts unread customer messages. listState={version,totalRooms,totalUnread} is global to the accessible scope, independent of filters. Sort rooms by lastActivityAt DESC then id DESC; read receipts do not change activity order. Apply list filters/listVisible to incoming rooms.

List snapshots freeze membership/order for 15 minutes, max 10,000 rooms and five active snapshots/account. Start with snapshot=true on page 1; later pages reuse listSnapshot with the same filters/limit. Do not combine both fields. Short/empty pages can contain access-removal holes; use totalPages to detect the end. Expiry/reset requires a fresh snapshot, not silently mixing live pages. Debounce refreshes; a sixth active snapshot returns 429.

Read: `PUT /api/admin/chatroom/sync/message/:chatRoomId/read`, body {} or matching optional readerType. Response data is an array of changed canonical messages. This is an entire-room operation, not a visible-message-only acknowledgement: seller readers mark user/admin messages read; admin readers mark user/seller messages read. Sending also marks unread messages from other roles read. Keep existing read behavior gated on the active latest-message view. Shared scope unread counts are not per-employee read state.

Reconnect using SSE retry/Retry-After with backoff and the existing single-flight token refresh. Honor 429 limits; do not open extra streams to bypass them. Heartbeats are normally every 15 seconds; a roughly 45-second watchdog can detect stale transport. On invalid/expired checkpoints or scope changes, clear only admin-chat state and bootstrap again.

## 9. Legacy FE compatibility and standalone uploads

Existing JSON chat legacy send is `POST /api/admin/chatroom/message/:chatRoomId`. It accepts replyToMessageId but retains non-deduplicating behavior; use sync sends for reliable new-send retries. Legacy history/read/list keep their existing contracts; legacy history omits message version/clientMessageId.

New multipart legacy send is `POST /api/admin/chatroom/message/:chatRoomId/attachments`. It uses the same required clientMessageId, payload, limits, canonical response and deduplication as the sync multipart endpoint. Legacy edit/delete use the same PATCH/DELETE bodies at `/api/admin/chatroom/message/:chatRoomId/:messageId`. Do not switch between multipart and JSON transport for retries of an unconfirmed message.

### Standalone upload removal (breaking change)

The following routes are removed from routing and Swagger and return 404:

| Removed endpoint | Replacement |
| --- | --- |
| `POST /api/admin/file/image/upload` | Product create/update with-images; chat /attachments; account multipart saves for avatars |
| `POST /api/admin/file/video/upload` | Advertisement create/update with-video, or chat message /attachments for chat videos |
| `POST /api/admin/file/document/upload` | Chat message /attachments for new documents |

Use product create/update with-images for new product images. There is no product-video or product-document field introduced by this change; do not silently convert old unsupported product media into image references.

`POST /api/admin/file/image/upload` is also removed (404), including the old avatar flow. Replace it with account multipart saves below. There are no remaining standalone admin file-upload endpoints.

Migration checklist for the sibling waterdrop-client-dev snapshot:

- FileUpload.tsx: keep selected File objects and local previews until Submit; replace immediate product/ad uploads with the entity multipart request. Release object URLs when no longer needed.
- productRealApi.ts / realApi.ts: replace product/ad upload-then-JSON orchestration when new files exist. Product creation followed by advertisement creation remains two entity requests; use the returned product ID for the advertisement. Remove unused generic video helpers after migrating their callers.
- Inbox.tsx / conversationRealApi.ts: replace uploadPendingAttachments plus JSON send with one multipart send when local files exist; retain JSON for text-only sends and original identities/files for retries.
- Settings.tsx: retain the selected File and local preview, then submit account fields plus avatar in one multipart PUT /api/admin/account/update. Remove its standalone upload call. APIStatusChecker.tsx: remove retired upload checks and check the current routes using their actual multipart contracts.
- Deploy the FE migration together with this backend change. The older FE snapshot still calls the removed image/video upload routes and is not compatible without migration. Do not fall back to removed endpoints after a multipart failure.

Existing JSON entity/message APIs and already uploaded URLs remain valid. JSON attachments contain required url and optional nullable name/mimeType/size; size is nonnegative bytes. Quote and mutation fields remain server-generated. Existing R2 objects, public access and download URLs are unchanged. Public documents preserve filenames with Content-Disposition; never append API bearer tokens to storage URLs.

### Account create/update with an avatar

These **existing paths** accept both application/json and multipart/form-data; JSON behavior remains compatible:

| Method/path | Authentication | Payload |
| --- | --- | --- |
| POST /api/admin/account/register | Public, existing 20/hour/IP registration limit | Required email/password; optional name, realName, phone, address. Supply name/realName/phone together or omit all three. Address requires the complete profile. Always creates a seller. |
| POST /api/admin/account/sub-account | Existing business bearer authentication; seller or platform admin only | Required name, realName, email, password, phone; optional address and parentId. Platform admin must specify a valid active seller parentId; a seller may only create its own employees. |
| PUT /api/admin/account/update | Existing business bearer authentication; exact account owner or platform admin | Required id UUID; optional name, realName, phone, address, email, companyInfo, role, status. Only platform admins may change role/status. |

Multipart fields are exactly **payload** (one JSON string, maximum 64 KiB) and **files** (exactly one binary image, maximum 10 MiB). Payload is an object and rejects unknown fields, client-generated IDs on create, avatarUrl/avatar_url, fileIds, path and form_uuid. The update payload may contain only id because the file supplies the change. Do not set the browser Content-Type manually.

Avatar files use content-based image detection; video/document/fake/empty images are rejected. Stored keys are images/account/<accountId>/<random UUID>.<detected extension>. The server allocates the account ID before upload for creation and writes the final avatar_url together with the account. Do not send the avatar file as a URL placeholder in payload. Replacing or clearing an avatar leaves earlier R2 objects untouched.

Example update payload (the avatar is a separate files part):

```json
{"id":"<account UUID>","name":"Updated display name"}
```

No-file saves use the original JSON body directly (no payload wrapper). JSON avatarUrl:null clears the avatar; existing avatar URL aliases remain backward compatible for JSON. Omitted update fields retain existing values. Existing name/phone/profile/company validations still apply; companyInfo is seller-only, nullable to clear, and its supplied fields merge as before. Changing email still requires the verified email-change workflow (409 ACCOUNT_EMAIL_CHANGE_REQUIRES_VERIFICATION); supplying the unchanged email is allowed. Allowed role values are seller/employee; status values are active/inactive/banned. Multipart updates cannot change password; use the password API.

Responses keep their existing shape: registration data={user,token} plus the normal refresh cookie; employee creation/update data is the normal public account object. avatar_url is the final public URL; passwords/credential internals remain hidden. Onboarding/email verification requirements and session behavior are unchanged. An unverified or incomplete seller must finish the existing onboarding flow before using business-protected account update.

Account multipart saves do **not** accept or implement Idempotency-Key. A lost create response may have committed: attempt login/recovery or reconcile the employee list before repeating creation; a repeated email returns 409. Retry of an avatar update can store another object. On known rejected saves the new upload is cleaned up; uncertain writes retain it to avoid deleting a committed avatar. Temporary local files are cleaned up after the request. Invalid fields/content return 400, missing authentication 401, insufficient permission 403, missing account 404, duplicate email 409, and oversized image/payload 413. Multipart requests without exactly one file are rejected; use JSON instead when no new image exists.

## 10. Errors, rollout and acceptance criteria

| HTTP/code | Required FE behavior |
| --- | --- |
| 400 | Validate the payload, UUIDs, file fields, mapping/count/type and business fields; retain editable local state |
| 401 | Use existing token-refresh/sign-in flow; rebuild multipart before retry |
| 403 | Respect ownership/role restrictions; chat may return CHAT_MESSAGE_NOT_OWNER or CHAT_MESSAGE_WINDOW_EXPIRED |
| 404 | Entity/room/variant unavailable; CHAT_REPLY_TARGET_UNAVAILABLE requires choosing/cancelling the reply |
| 409 IDEMPOTENCY_KEY_CONFLICT | Do not retry changed product/ad inputs with the old key |
| 409 IDEMPOTENCY_IN_PROGRESS | Do not create a second submission; reconcile/retry the pending operation |
| 409 CLIENT_MESSAGE_ID_CONFLICT | Do not reuse the chat identity for changed content/files/reply |
| 409 CHAT_MESSAGE_VERSION_CONFLICT | Reconcile the latest row before another edit/delete |
| 409 CHAT_MESSAGE_DELETED | Stop editing and show deleted state |
| Other 409 | Preserve existing business messages, e.g. deleted product or current non-archived advertisement |
| 413 | Reduce file/payload/body size; do not endlessly resend the same oversized request |
| 415 | Send multipart/form-data with browser-generated boundary |
| 429 | Honor Retry-After for upload/stream/snapshot limits as applicable |
| 5xx/network failure | Keep original submission identity/files; a lost response does not prove failure to commit |

Stream recovery codes include ADMIN_CHAT_STREAM_CURSOR_INVALID (400/403), ADMIN_CHAT_STREAM_CURSOR_EXPIRED (410), ADMIN_CHAT_LIST_SNAPSHOT_INVALID (400), ADMIN_CHAT_LIST_SNAPSHOT_EXPIRED (410), ADMIN_CHAT_LIST_SNAPSHOT_TOO_LARGE (409) ADMIN_CHAT_LIST_SNAPSHOT_LIMIT / ADMIN_CHAT_STREAM_LIMIT (429), and CHAT_HISTORY_CURSOR_INVALID (400). Discard invalid/expired chat checkpoints or snapshots and re-bootstrap instead of mixing incompatible state.

Confirm the target backend has the new endpoints and reply/edit-delete schema support before enabling FE controls. Older backends can ignore unknown JSON fields; a successful response alone does not prove a reply or edit was supported. Check returned fields and target Swagger.

Acceptance criteria:

1. Account avatars save through multipart registration/employee creation/update with final avatar_url and unchanged permissions/onboarding. All three old admin upload paths return 404. No-file saves/text-only messages keep their JSON routes. Only selected local files are uploaded at Submit.
2. Product cover/gallery/variant mappings preserve order; one file can be reused across positions. Twenty new files are accepted, twenty-one rejected; retained images can make a product exceed twenty stored images.
3. Product/ad retries preserve the UUID header and original data; changed data conflicts, duplicate clicks/replays do not create duplicate entities. Both return final public URLs.
4. Ad video-only saves work; creating a second non-archived ad is rejected; video changes do not alter funding/status or remove earlier files.
5. Chat supports mixed media/documents, filenames, attachment-only messages and replies. Retry keeps the same clientMessageId/reply and does not duplicate a send.
6. Quote navigation fetches bounded context in both directions and returns to latest without losing draft/pages/scroll state.
7. Author-only controls use the server isOwn field across browsers/devices and never equate seller role with account ownership. Seller/employee views of the same live/replayed message must disagree correctly; partial read patches preserve ownership. Expiry uses original createdAt and server policy; editing does not renew it.
8. Soft deletion hides content/files/actions, updates quoting messages to 原訊息已刪除, and edits show blue 已修改.
9. Optimistic changes roll back without a full-room reload; stale REST/receipts cannot restore old content/quotes or resurrect deleted state.
10. New sends, mutations, reconnect/replay and account changes reconcile by their own versions/checkpoints without duplicate streams or leaked session state.
