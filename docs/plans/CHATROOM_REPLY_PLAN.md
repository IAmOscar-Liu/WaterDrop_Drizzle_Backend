# Chatroom message replies

Date: 2026-12-02
Status: Backend merged locally into `development` on 2026-12-10; dev schema is current through `0078_ordinary_quicksilver.sql` (replies were added by `0077_eager_slyde.sql`). Local migration `0129_brainy_talos.sql` is applied. Flutter changes remain in its separate project. No staging migration or remote deployment was performed during this merge. Seller web integration is documented in `docs/api/FE-confirmation/FE_API_IMPLEMENTATION_REFERENCE.md`; its UI was not changed. Copy remains available alongside Reply in Flutter.

## Implemented behavior

A reply is a normal chat message linked to one earlier message in the same room. It stays in the chronological conversation; it does not create a separate thread.

- Flutter: extend the existing long-press 「複製」 menu with 「回覆」 for saved messages. Show the original sender and a short quote above the composer, with an X to cancel. Keep typed text and selected attachments when selecting/cancelling a reply.
- Seller web: provide a reply action beside each saved message and the same composer preview. Use a multiline textarea so pasted/typed newlines survive; Enter sends, Shift+Enter inserts a newline, and IME composition must not trigger sending.
- Sending shows a compact quoted block above the new content/attachments. Quotes preserve meaningful text but use a bounded preview in the UI; text-only, attachment-only, and mixed messages are supported.
- Users can reply to their own or the other party's saved messages. Replies to replies quote only the selected message, without recursively nesting its own quote.
- Tapping a quote locates and briefly highlights the original message. If it is outside loaded history, fetch a bounded context window instead of loading every earlier page. Provide a return-to-latest control.
- Pending/failed local messages are not reply targets. Do not submit a reply until its target has a server message ID.
- Sending a reply still requires new text or an attachment; selecting a target alone is not a valid message.
- If a target is unavailable, show 「原訊息無法顯示」 and allow cancelling/reselecting the reply. Never silently send a failed reply as an ordinary message.

Implemented scope: backend, Flutter, and a seller-web integration handoff. The new `waterdrop-admin-client` currently has no chatroom page; adding a new chat UI there is outside this feature. The existing seller UI is the 地平線 inbox; implementation there should use its confirmed source checkout rather than assuming a local copy matches the VM.

## Current architecture

`chat_messages` stores content and attachments but has no parent-message reference. App and admin synchronization send paths share `writeChatMessage` in `src/repository/chatroom.ts`. It handles room authorization/locking, client-generated retry IDs, message creation, read updates, and SSE publication in one transaction.

Current synchronization routes:

| Consumer | Send | History |
| --- | --- | --- |
| App | `POST /api/chatroom/sync/message/:chatRoomId` | `GET /api/chatroom/sync/history/:chatRoomId` |
| Seller/admin web | `POST /api/admin/chatroom/sync/message/:chatRoomId` | `GET /api/admin/chatroom/sync/history/:chatRoomId` |

Flutter's `ChatMessage`, `ChatDraft`, `ChatMessageWidget`, and both sync/legacy chatroom pages need to retain the reply reference. The seller inbox likewise needs its API types, optimistic messages, retry handling, and SSE merge logic updated.

## Database design

Add nullable `chat_messages.reply_to_message_id` UUID referencing `chat_messages.id`, with an index for referencing-message lookups. Existing rows remain null. Add the Drizzle self-relation with an explicit relation name.

Use `ON DELETE SET NULL`; deleting a target must not cascade-delete subsequent replies. Current chat has no message recall/edit feature. A physical deletion clears the link; no deleted original content is retained in a stored quote snapshot. If recall/soft deletion is introduced later, it needs its own redaction policy, including retained SSE events.

Store only the reference, not client-supplied quote text or duplicated message content. Build a bounded, one-level quote projection from the original record and its attachments. Batch-fetch targets for a history page to avoid one query per message. A source outside the current page must still have a quote in the reply response.

Database constraints ensure referential integrity. The shared write transaction must additionally enforce that the target belongs to this same accessible room. A foreign key alone does not enforce that rule.

## Send contract and validation

Extend existing send APIs with optional nullable `replyToMessageId`. Omitted or null means an ordinary message. Keep the existing paths and current content/attachment validation.

```json
{
  "content": "請問這個方案包含哪些功能？",
  "clientMessageId": "<UUID>",
  "replyToMessageId": "<original-message-UUID>"
}
```

Keep the existing sender fields/derivation for each route: App sends as user; seller/admin identity remains resolved by the backend. The example shows only the fields relevant to replies.

Validate UUID format in the matching App/admin Zod middleware. Pass the field through controller/service/repository, including legacy send routes that use the shared write path. Reject forged quote objects rather than accepting client-provided original text or sender identity.

In the existing room/feed lock order and transaction:

1. Verify room access, active state, and sender role as today.
2. Process an existing `clientMessageId` replay without producing another message/event/notification.
3. For a new message, validate the reply target's existence and room membership before insertion.
4. Insert the message/reference, produce its quote projection, and publish via the existing event transaction.

For a missing or different-room target, return a generic `404 CHAT_REPLY_TARGET_UNAVAILABLE`, with no information about another room. Preserve existing authorization failure behavior for inaccessible rooms.

Include the normalized target ID in the retry fingerprint when present. Reusing the same retry ID with another target must return `409 CLIENT_MESSAGE_ID_CONFLICT`. Preserve the exact existing fingerprint for ordinary messages so retries created before rollout still replay successfully; null and omission must be equivalent. Server-generated system messages continue working without a reply field.

## Message response and synchronization

Add these optional/additive fields to message responses:

```json
{
  "replyToMessageId": "<original-message-UUID>",
  "replyTo": {
    "id": "<original-message-UUID>",
    "senderType": "seller",
    "contentPreview": "原訊息摘要…",
    "attachmentCount": 1,
    "attachmentKind": "image",
    "available": true
  }
}
```

Ordinary messages use null for both fields. The quote is a single-level summary, never another full recursively serialized message. Bound previews (for example, 200 Unicode characters) without splitting emoji/surrogate pairs. For attachment-only targets, display an appropriate label such as 「圖片」／「影片」／「附件」. Do not expose sender identities or attachment storage internals.

Use the same reply representation for send responses, sync/legacy history, room last-message projections, and message.created events in both App/admin SSE feeds. Existing messages.read events remain minimal id/version/isRead patches; clients retain the existing quote while applying them. Inventory every `canonicalChatMessage` and legacy message projection call site. Old retained SSE events may lack reply fields; new clients must interpret missing fields as null.

A reply remains one message: preserve current unread/badge counters, read handling, and notification deduplication. Push previews continue using the new message's content/attachment label, without copying the original quote into notification text.

## Jump to an original outside loaded history

New routes, with shared repository logic and separate App/admin validation/authentication:

- `GET /api/chatroom/sync/history/:chatRoomId/around/:messageId?limit=20`
- `GET /api/admin/chatroom/sync/history/:chatRoomId/around/:messageId?limit=20`

Return a bounded window containing the original, its target ID, and opaque boundaries for older/newer messages. Require access to the room and verify the target belongs to it before returning anything. Use the existing `(createdAt, id)` ordering and signed/scoped cursor conventions, not offset arithmetic.

Extend sync history with an `after` cursor for loading forward from a historical window. `before` and `after` are mutually exclusive; either cursor is incompatible with page/date filters. Preserve existing default descending-order history behavior and existing `before` responses. Implemented windows remain newest-first; around splits the limit across older/target/newer records, and before/after exclude their boundary. See the API handoff for exact semantics.

Clients keep the live timeline separately from the historical context window. SSE still merges into message storage while viewing the original; returning to latest restores the live list without dropping or falsely marking unseen messages as read. Cancel a context fetch if the room/session changes. Show a recoverable error if the original cannot be located.

## Flutter and seller-web state

- Model the reply target and quote separately from the new message's content.
- Freeze the target into each outgoing draft before clearing the composer; pending bubbles show the same quote immediately.
- Retry the failed draft with the same `clientMessageId` and target, even if a different reply is now selected in the composer.
- Clear selection on room change/sign-out, not on a normal incoming SSE event.
- Confirm a pending message by retry ID/server ID without duplicating it or losing its quote when REST and SSE arrive in either order.
- Older server responses missing the additive fields must parse safely. Roll out the backend before enabling reply sending in clients. Flutter only offers Reply when a saved message payload contains replyToMessageId (including null); older backend payloads retain Copy without offering Reply.
- Keep actual newline characters in sent content. The backend must not reinterpret literal `\n` or `/n` as newlines.

## Documentation and checks

Update Swagger for all affected admin send/history schemas, response components, SSE examples, and the new around-history endpoint. Update admin Zod validation in the same implementation change. Keep App integration in its own Flutter handoff; the seller/admin handoff should document only web-facing APIs.

Backend integration checks (disposable database):

- Valid user/seller/admin replies, own-message replies, attachment-only targets, and replies to replies.
- Reject unknown UUIDs, different-room targets, inactive/inaccessible rooms, and forged summaries.
- Retry replay versus changed-target conflicts, including compatibility with pre-rollout ordinary-message fingerprints.
- Quote projection when the original is outside the page; consistent REST/SSE shapes; legacy/system sends unaffected.
- No duplicate message, unread increment, event, or push on a replay.
- Around/forward/backward history ordering, equal timestamps, cross-room cursors, missing originals, and permission checks.

Client checks:

- Select/cancel reply, preserve composer text/files, quote text/attachment display, and multiline content.
- Pending/failure/retry behavior; REST/SSE ordering; room/session switch during upload/context fetch.
- Jump to loaded/unloaded originals, highlight/return to latest, and receive messages while viewing history.
- Old payloads without reply fields and inaccessible-target errors.

## Delivery order

1. Agree on this plan and confirm the seller-web source/implementation scope.
2. Schema/shared write validation, response projection, retry compatibility, and backend tests.
3. Bounded context/history navigation APIs and tests; Swagger and separate handoffs.
4. Flutter composer/bubbles/drafts/context navigation; seller web integration.
5. Local end-to-end user↔seller verification, then staged dev/stg deployment with migrations before clients.

Generate migrations using each environment's established Drizzle workflow. Apply only to local during implementation unless explicitly instructed otherwise. No production rollout is included.
