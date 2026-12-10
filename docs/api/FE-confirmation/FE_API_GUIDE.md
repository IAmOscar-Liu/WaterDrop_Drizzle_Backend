# FE guide: account, product, advertisement and chatroom changes

Updated 2026-12-10. For seller/admin web developers. This is the short handoff; the [complete AI implementation reference](FE_API_IMPLEMENTATION_REFERENCE.md) contains payloads, responses, retry rules and acceptance criteria.

## What to change

Keep using the existing JSON APIs when no new files are uploaded. Use the new multipart APIs to submit files and save the account, product, advertisement or message in one request. Existing JSON APIs remain compatible.

| Action | New endpoint |
| --- | --- |
| Register seller with avatar | `POST /api/admin/account/register` (also accepts JSON) |
| Create employee with avatar | `POST /api/admin/account/sub-account` (also accepts JSON) |
| Update account with avatar | `PUT /api/admin/account/update` (also accepts JSON) |
| Create product with images | `POST /api/admin/product/create-with-images` |
| Update product with new images | `PUT /api/admin/product/:id/with-images` |
| Create advertisement with video | `POST /api/admin/advertisement/create-with-video` |
| Replace advertisement video | `PUT /api/admin/advertisement/:id/with-video` |
| Send chat attachments | `POST /api/admin/chatroom/sync/message/:chatRoomId/attachments` |

Each multipart request has a JSON text field named `payload` and binary parts named `files`. Use the existing account bearer token for protected routes; registration remains public. Let the browser set the multipart Content-Type.

## Removed standalone uploads

**Breaking change:** all standalone admin uploads have been removed (404): `/api/admin/file/image/upload`, `/api/admin/file/video/upload` and `/api/admin/file/document/upload`. Use account/product/ad/message multipart saves instead. Keep local previews until Submit and remove the separate upload step and retired API health checks.

Existing JSON saves and previously uploaded public URLs still work; stored R2 objects and public access are unchanged. The older FE snapshot still calls separate uploads, so migrate Settings as well as product/ad/chat flows before deploying this backend change with that FE.

## Account avatars

The existing registration, employee creation and account update routes now accept multipart as well as JSON. Send one avatar image in `files` and the usual account fields as a JSON string in `payload`. Limit: **10 MiB for the image**, **64 KiB for payload**. No file IDs, storage path or form UUID are needed.

- For an avatar-only update, payload needs just the account `id`. With a new file, omit `avatarUrl` and `avatar_url`; the server supplies the final URL.
- Use JSON for changes without a new avatar, including clearing an avatar with `avatarUrl: null`.
- Permissions and onboarding remain the same: registration creates a seller; sellers/admins create employees; only the account owner or a platform admin may update an account.
- Registration returns the normal user/token response; update and employee creation return the normal account response with final `avatar_url`. Earlier avatars remain stored after replacement.
- These account saves have no idempotency-key support. If a registration response is lost, reconcile through login/recovery rather than assuming the account was not created.

## Products

Use `URL.createObjectURL(file)` to preview selected images/videos locally, including account avatars and chat attachments, without uploading them. Upload only the selected files when the user submits. Call `URL.revokeObjectURL(url)` when a preview is removed/replaced or its component unmounts. Preview `blob:` URLs are for display only; submit the original files.

- A product request accepts up to **20 newly uploaded images**. Existing retained images do not count toward that limit; updates can add more images over time.
- Limit: **10 MiB per image**, **50 MiB for the whole request**, including product data and multipart overhead.
- FE assigns a file ID to each new image. The payload uses these references for the cover, product images and variant images. The server returns final URLs.
- The same uploaded image may be used in several positions without uploading it again.
- When changing an image list, send the complete list in the desired order, including retained URLs. An omitted list stays unchanged; an empty list removes its references.
- Removed references do not physically delete earlier R2 objects.

Sellers can manage their own products; platform admins can manage products across sellers. Employees cannot create/update products. Existing variant, stock, category and product-name rules still apply.

## Advertisements

Advertisements currently have one video. Send exactly **one video** with product/title information when creating, or with optional title/description changes when updating.

- Limit: **50 MiB for the whole request**, including metadata and multipart overhead.
- A video-only update is supported. Omitted text fields stay unchanged; a null description clears it.
- Only the product seller or a platform admin may create/update an advertisement. Employees cannot.
- Each product can have only one non-archived advertisement. Archive the current one before creating a replacement.
- Video replacement leaves status, balances and funding records unchanged. Earlier video objects remain stored.

## Retries for product and advertisement saves

Each multipart save requires an **`Idempotency-Key` UUID header**. Reuse it for network retries of the same submission; use a new key for a new save. The server prevents duplicate writes and rejects changed submissions using an existing key.

The server assigns IDs and stores uploads directly under their final product/advertisement folders. FE does not need `form_uuid`, temporary R2 folders or a copy/move step.

## Chatroom attachments and replies

- Send text-only messages through the existing JSON sync endpoint.
- With new attachments, use the multipart chat endpoint: **1–20 files**, **50 MiB of file bytes combined**. Images, videos, PDF, UTF-8 TXT, XLS/XLSX and DOC/DOCX are supported.
- Generate one `clientMessageId` per new message and reuse it with the original content, reply target and files on retry. Chat does not use the product/ad `Idempotency-Key` header.
- Replies use `replyToMessageId`. The server returns the quote preview; FE must not construct or submit a copied `replyTo` snapshot.
- Clicking an available quote should open the original message's history context, highlight it, and offer a return to the latest messages.
- Received documents need filename/type/size and a download/open action. Storage URLs remain public.

Keep the existing seller/admin live updates. New messages, read receipts and message changes arrive through the same admin chat stream.

## Editing and deleting messages

Only the **exact author** may edit/delete a message. A seller and an employee sharing `senderType=seller` cannot change each other's messages. Platform admins cannot edit other authors' messages or automated messages.

| Action | Endpoint |
| --- | --- |
| Edit text/caption | `PATCH /api/admin/chatroom/sync/message/:chatRoomId/:messageId` |
| Soft-delete message | `DELETE /api/admin/chatroom/sync/message/:chatRoomId/:messageId` |

- Local configuration allows **15 minutes from the original send time**. Edits do not extend it. Use the policy supplied by the server rather than hardcoding a separate FE limit.
- Editing changes text only; sent attachments and the reply target remain unchanged. Preserve any unsent draft when entering/exiting editing.
- Show **已修改** in blue for edited messages, **此訊息已刪除** for deleted messages, and **原訊息已刪除** when a quote's original was deleted.
- Apply edit/delete optimistically with rollback. Update the affected message and quotes in place; preserve pagination and scroll position.
- Deleted messages have no content/attachment/copy/reply/edit/delete actions. Earlier public file URLs are not revoked.

**Message ownership:** every full message now includes `isOwn`, computed for the logged-in account. Use it across devices instead of browser records or `senderType`. History, send/edit/delete responses, list `lastMessage`, and SSE live/replayed messages all include it. Show edit/delete only when `isOwn === true`, the message is not deleted, and the server mutation window has not expired. Unknown old account authors and automated messages return false. Clear account-specific chat state when switching accounts. No database migration is needed.

## Handoff checks

Before release, verify uploads, mixed retained/new image ordering, replies, retry behavior, ownership, expiry, deletion labels and live updates. Confirm the target backend supports the new endpoints before enabling the controls.

Swagger is available at `/api-docs`. Use the complete reference for exact field requirements, legacy endpoint compatibility and error handling. This guide covers only the recent account/product/advertisement/chatroom work; unrelated older API contracts remain separate.
