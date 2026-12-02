# Versioned user consent management

Date: 2026-12-02

Status: **Backend and Flutter implemented on their respective `feat/user-consent-management` branches; local enforcement enabled for App testing; remote rollout pending.** The branch was synced to `origin/development` at `0da8235`. Local migration `0127_big_owl.sql` is applied, the initial local version is published (enforcement subsequently enabled for testing at revision 2), and both initial HTML variants are uploaded and verified in R2. Development rollout was subsequently authorized: expand-only dev migration `0077_eager_slyde.sql` and enforcement initialization are complete; see `docs/operations/USER_CONSENT_DEVELOPMENT_ROLLOUT.md`. Staging remains unchanged. The live dev API still requires deployment. See the [FE handoff](../api/FE-confirmation/ADMIN_USER_CONSENT_API_CHANGES.md), [Flutter handoff](../api/FLUTTER_USER_CONSENT_API_CHANGES.md), and [upload receipt](../operations/USER_CONSENT_INITIAL_UPLOAD_2026-12-02.json).

Implementation decisions superseding the draft below: reuse `waterdrop-storage-dev` for local/development and `waterdrop-storage-stg` for staging, with a sibling `consent/` directory alongside `images/` and `videos/`. Local/development share the `consent/local-development/` namespace and accelerated HTML; staging uses `consent/stg/` and standard HTML. Draft objects are AES-256-GCM ciphertext in those same buckets; decryption keys stay in PostgreSQL and are never exposed through API responses. Authenticated sandboxed HTML preview replaces signed draft URLs. No new bucket or Worker is required. A fourth table, `consent_audit_events`, preserves publication/enforcement audit events. Immutable final HTML is public only when prepared for publication. Existing HTML assets remain solely as bootstrap inputs and a pre-initialization fallback; published content is served from R2.

Confirmed management flow: **platform admin uploads an HTML document, previews it, then explicitly publishes it**. Uploading alone does not require users to agree again.

## 1. Outcome and scope

Each published consent version has an immutable HTML document in Cloudflare R2. PostgreSQL stores version metadata, the currently required version, publication audit data, and each user's acceptance history. Whenever a new version is published with enforcement enabled, authenticated App users must explicitly accept that version before continuing normal App use.

The App displays the exact version it submits for acceptance. Changing the required version while a user is reading cannot result in that user accidentally accepting a different document.

Scope includes backend management APIs, App APIs, backend enforcement, and the Flutter integration. Management FE implementation is a separate consumer of the admin API; its project was not supplied. First release supports one required agreement, `user-consent`, in Traditional Chinese. Scheduling, multiple separately accepted policies, PDF uploads, email campaigns, and acceptance-report exports are outside the initial scope.

The supplied Flutter repository is `/Users/oscar/Desktop/my_code/flutter/flutter_ad_ecommerce`. Flutter implementation was subsequently authorized on its `feat/user-consent-management` branch. Its existing `pubspec.yaml` version edit was preserved.

## 2. Historical behavior before this feature

| Area | Current implementation | Gap |
| --- | --- | --- |
| Document | Public `GET /api/file/user-consent` sends an HTML file through `src/controller/file.ts`. | Documents are shipped with backend source, with no version identity. |
| Environment | `src/lib/userContentAssets.ts` selects separate local/development and normal consent assets. | These contents differ, so they must not be collapsed into one shared production object. |
| Acceptance | `POST /api/auth/terms-accepted-at` updates `users.termsAcceptedAt` using server time and returns the user. | Request has no version; stored timestamp cannot establish which document was accepted. |
| App prompt | `lib/pages/home_page.dart` opens the consent page only when `termsAcceptedAt == null`. | Existing users never have to agree again, and navigation outside Home can bypass the prompt. |
| Consent screen | `lib/pages/user_consent_page.dart` blocks back navigation, signs out on confirmed refusal, and enables Agree after `complete-reading`. | It loads a moving backend URL and submits a versionless acceptance. |
| Read-only views | Sign-in and Mine link to the existing document URL. | These must keep working during migration. |
| Storage | `src/lib/cloudflare.ts` already uploads to R2 through the S3 SDK with immutable cache headers. | Need a dedicated HTML upload path, immutable object identity, integrity metadata, and controlled publishing. |
| Authentication | Shared `isAuth` handles both App and backend accounts. | Consent enforcement must resolve a real App user and must not apply to admin/seller/employee identities. |
| App errors | Dio coordinates refresh only for `401`; `AppFailure` preserves error codes. SSE has its own auth/reconnect path. | `CONSENT_REQUIRED` needs a dedicated routing response in REST and SSE, without token-refresh loops. |

## 3. Storage and version lifecycle

### Cloudflare R2

- Reuse existing R2 configuration and SDK infrastructure; do not expose credentials to FE or App.
- Add a dedicated consent uploader rather than broadening generic image/video upload permissions. Only a platform admin can upload HTML.
- Use server-generated keys such as `consent/local-development/published/<versionId>/<sha256>.html` and `consent/stg/published/<versionId>/<sha256>.html`. Local/development intentionally share the existing dev bucket and content namespace; staging remains isolated in its existing bucket.
- Store HTML bytes only in R2 after upload. A bounded temporary file is acceptable during upload and must be cleaned up on success or failure; do not add uploaded versions under `src/assets` or Git.
- Proposed initial upload limit: 2 MiB, UTF-8, `.html`, with HTML content validation. Validate bytes rather than trusting the filename/MIME alone. Require a self-contained document without remote scripts, frames, or credential-bearing content. Flutter injects the reading-completion observer; uploaded HTML must contain no scripts or inline event handlers.
- Record a SHA-256 of the uploaded bytes, content type, and byte size. Use `Content-Type: text/html; charset=utf-8` and immutable cache headers on each version object.
- Never overwrite a version object. Use a fresh version ID and conditional object creation (`If-None-Match: *`); an existing-key conflict must fail rather than replace content.
- Keep existing bucket delivery configuration for local/development and staging. Drafts are encrypted before upload, so their public URLs reveal no HTML. Preview decrypts server-side behind admin authentication with a sandboxed CSP. Publication writes verified plaintext to a fresh immutable published key. Production delivery configuration remains a later rollout concern.
- Store the object key and final delivery URL; never expose a draft decryption key or object key in API metadata. Preview is an authenticated HTML endpoint.

Cloudflare supports [conditional S3 writes](https://developers.cloudflare.com/r2/api/s3/conditional-operations/). Its [public-bucket guidance](https://developers.cloudflare.com/r2/buckets/public-buckets/) and [platform limits](https://developers.cloudflare.com/r2/platform/limits/) distinguish production custom domains from managed development URLs.

### PostgreSQL

Implemented tables in `src/db/schema.ts`:

| Table | Key fields and purpose |
| --- | --- |
| `consent_policies` | One `user-consent` policy row per database: primary `key`, nullable `currentVersionId`, `enforcementEnabled` (initially false), monotonically increasing `revision`, and `updatedAt`. Provides one lockable source of truth for the current requirement. |
| `consent_versions` | `id`, `policyId`, human-readable `version`, `title`, `locale` (`zh-TW` initially), storage `objectKey`, internal `draftEncryptionKey`, published `documentUrl`, `documentSha256`, `byteSize`, `contentType`, `createdAt`, `createdByAccountId`, nullable `publishedAt` and `publishedByAccountId`. Unique `(policyId, version)`; immutable document identity. |
| `user_consent_acceptances` | `id`, `userId`, `versionId`, `documentSha256`, server-generated `acceptedAt`, and acceptance source. Unique `(userId, versionId)` makes retries idempotent. This references App `users`, never backend `accounts`. |

The fourth table, `consent_audit_events`, records publication actions, enforcement switches, actor IDs, affected version IDs, resulting revisions and timestamps in an append-only audit trail. Do not cascade-delete published consent versions or erase acceptance evidence through admin version management. Follow the repository's account-deletion/history policy for user references and any future anonymization.

The legacy `users.terms_accepted_at` column is removed by a subsequent local migration. The user response and Flutter model no longer contain `termsAcceptedAt`; only `user_consent_acceptances` records version, hash and acceptance time. Existing versioned evidence is preserved; legacy timestamps are not converted into versioned acceptance.

### Lifecycle and concurrency

1. Upload creates an unpublished version. Document bytes/identity are immutable; replacing an upload means creating another version. Draft title/label editing can be omitted from the first release.
2. Admin previews the draft. Preview has no effect on the current policy or user access.
3. Before publication, verify stored bytes/hash and the final delivery object. Only then lock the policy row and atomically mark the version published, update `currentVersionId`, increment `revision`, and record the publisher.
4. Require `expectedPolicyRevision` for publication and enforcement changes. Concurrent or stale admin actions return `409`; do not silently overwrite another publication. Retrying publication of the already-current version has no effect.
5. A published version remains readable and immutable after replacement. The App only needs acceptance of the current version, not every version it missed.
6. Do not reactivate a historical version as a new release: users may already have accepted it. A correction/rollback creates and publishes a new version, even if it reuses earlier text, so every new release gets fresh acceptance.
7. Acceptance locks the policy row in a mode that conflicts with publication, confirms the submitted version/hash still match the current requirement, and inserts acceptance with an atomic unique constraint. Use the same lock ordering throughout. A stale version returns `409 CONSENT_VERSION_CHANGED`, without creating acceptance for the new version.
8. Duplicate acceptance preserves the original acceptance time and returns the current status. Client-supplied user IDs or acceptance times are rejected.
9. R2 operations and DB transactions are not atomic together. Complete upload/copy before the short DB publish transaction. Failures leave the old policy intact. Track unpublished orphan objects for delayed cleanup; never delete published objects or acceptance history as upload cleanup.

## 4. API contracts

The backend endpoints below are implemented. They preserve the repository response envelope; admin routes are documented in Swagger. See the separate FE and Flutter handoffs for integration.

### Admin management — FE only

All routes live under `/api/admin/user-consent`, use `isAuth` plus `isAdmin`, and validate request shapes in `src/middleware/admin/userConsent.ts`.

| Method and path | Request / behavior |
| --- | --- |
| `GET /api/admin/user-consent` | Returns current policy, revision, and enforcement state. |
| `GET /api/admin/user-consent/versions` | Paginated version history with publication metadata; filters `published`/`draft`. |
| `POST /api/admin/user-consent/versions` | Multipart `file`, `version`, and `title`; creates an unpublished HTML version. No automatic publication. |
| `GET /api/admin/user-consent/versions/{id}` | Version metadata only. No arbitrary URL fetching. |
| `GET /api/admin/user-consent/versions/{id}/preview` | Authenticated, sandboxed HTML preview; no decryption keys or signed URLs are exposed. |
| `POST /api/admin/user-consent/versions/{id}/publish` | Body `{ "expectedPolicyRevision": 3 }`; publishes only a valid, previously unpublished version belonging to this policy. |
| `PUT /api/admin/user-consent/enforcement` | Body `{ "enabled": true, "expectedPolicyRevision": 4 }`; controlled rollout switch, audited. Enabling requires a published current version. |

Return `403` for seller/employee/App identities. No delete or overwrite endpoint for published content. Listing acceptance histories or individual users is not required for this first release.

### App APIs

| Method and path | Request / behavior |
| --- | --- |
| `GET /api/user-consent/current` | Public current published metadata for sign-in/read-only display; no drafts or user-specific acceptance. No permanent cache for this moving pointer. |
| `GET /api/user-consent/status` | Authenticated App user; returns current requirement and their acceptance status. Exempt from the consent gate. |
| `POST /api/user-consent/accept` | Authenticated App user; body `{ "versionId": "<uuid>", "documentSha256": "<sha256>", "agreed": true }`. Exempt from the gate, but validates exact current version/hash inside the acceptance transaction. |

Example status/acceptance response:

```json
{
  "success": true,
  "data": {
    "policyRevision": 4,
    "enforcementEnabled": true,
    "requiresConsent": true,
    "currentVersion": {
      "id": "<uuid>",
      "version": "2026-12-02.1",
      "title": "水滴平台服務條款與會員積點回饋協議",
      "locale": "zh-TW",
      "documentUrl": "https://<consent-domain>/consent/production/user-consent/<uuid>/<sha256>.html",
      "documentSha256": "<sha256>",
      "publishedAt": "2026-12-02T04:00:00.000Z"
    },
    "acceptedVersionId": null,
    "acceptedAt": null
  }
}
```

Define `acceptedVersionId`/`acceptedAt` as the user's latest historical versioned acceptance, or null. `requiresConsent` is true when enforcement is enabled and there is no acceptance of `currentVersion.id`. A valid existing acceptance of the current version is checked directly, not inferred from timestamp or version-label sorting. Before initialization, metadata/status may return `currentVersion: null` only while enforcement is disabled.

Metadata/status responses use `Cache-Control: no-store`; immutable document URLs can be cached. Login/profile should expose a compact consent summary using the same calculation, while retaining all existing user fields and login/token response shapes. Status remains the canonical full response.

Use existing failure fields, without relying on unimplemented arbitrary error metadata:

| Status/code | App action |
| --- | --- |
| `403 CONSENT_REQUIRED` | Fetch status and open the consent gate; do not refresh the token or replay the failed business request. |
| `409 CONSENT_VERSION_CHANGED` | Fetch status, load the new document, reset reading/Agree state, and require explicit acceptance again. |
| `400 VALIDATION_FAILED` | Invalid payload, missing version/hash, or `agreed` not true. |
| `401` | Existing auth-refresh/login handling. |
| `503 CONSENT_UNAVAILABLE` | Requirement cannot be evaluated or initialized while enforcement is enabled; show retry, do not grant access. |

Add public error messages/codes to `src/lib/errorPolicy.ts`; the existing serializer must not erase them in staging/production. The App fetches current metadata from status instead of requiring new failure-envelope fields.

### Existing URLs and older Apps

- Keep `GET /api/file/user-consent` public. After cutover, redirect it to the published immutable Cloudflare HTML URL with non-permanent, non-cached redirect semantics. It remains useful for old sign-in/Mine read-only links. Do not mark a moving alias immutable.
- Flutter owns the `complete-reading` bridge and injects the observer after loading script-free HTML. Register handlers before starting navigation. Script-free versions require the updated App; legacy clients depending on an embedded HTML callback cannot enable Agree with these versions.
- Remove `POST /api/auth/terms-accepted-at`; it returns `404` regardless of enforcement. Flutter uses the versioned accept endpoint.
- Existing HTML assets may remain as a temporary pre-cutover fallback only while enforcement is disabled and no Cloudflare version exists. After verified cutover, remove runtime reliance on both consent HTML assets. Keep help-center JSON routing unchanged.

## 5. Backend enforcement

Add a dedicated `requireAppConsent` check at the shared authenticated App request boundary, after identity resolution. Do not simply gate every URL in `app.ts`: login, consent resolution, admin APIs, public document loading, and third-party callbacks have different requirements.

- Resolve and validate a real App `users` row before acceptance/status access. A backend account token must never write a `user_consent_acceptances` row. Preserve current account/session checks for admin, seller, and employee traffic.
- Gate authenticated App business APIs for users who have not accepted the current required version. Audit route coverage, including shared file uploads and both legacy and sync/chat/notification paths.
- Keep explicit method-and-route exemptions for login, own-profile GET, consent current/status/accept, public consent HTML, reference/help content needed to read consent, and device-token deletion needed by logout. The retired timestamp-only acceptance route is not exempted or handled. Do not exempt all `/api/auth/*` or all `GET` requests.
- Preserve existing bank-list and support authentication/response contracts for their intended clients. Define consent exemptions centrally rather than having client URL parameters decide enforcement.
- Never apply the App gate to `/api/admin/*`, ECPay/payment/logistics callbacks, cron, or workers. Existing payments, delivery observations, notification creation, and refunds already being processed continue independently of foreground consent.
- Do not cache a user's consent state solely in a JWT or a long-lived process cache. First release reads authoritative policy/acceptance state per protected request so publication affects already-issued tokens on the next request.
- Start the gate before any business mutation. A request authorized just before a publication can finish; do not claim publication can undo in-flight side effects.
- SSE must check on connection and periodically/before subsequent event emission. Close with a distinct consent-required control and let Flutter enter the gate; avoid indefinite stale authorization or treating consent as token expiry. Set a bounded recheck target (for example 30 seconds), and test that bound.

Acceptance and publication are strictly serialized. Business-request enforcement takes effect at its next authorization check; App foreground/resume checks and bounded SSE rechecks cover sessions that are already open.

## 6. Flutter changes

Flutter is now implemented on its `feat/user-consent-management` branch. The gate is inside the authenticated root layout so it preserves the full matched route and its extras without mounting protected content. See the Flutter repository document for implemented behavior and validation.

| File / area | Planned change |
| --- | --- |
| `lib/models/account_info.dart` plus consent model | Parse versioned consent summary; remove the legacy timestamp property. Model current version/hash/URL and explicit loading/error states. |
| New consent provider | Fetch current/status, submit version-bound acceptance, invalidate on user/session change, and serialize concurrent checks. An old request must not overwrite a different user's state. |
| `lib/provider/account_provider.dart` | Consume login/profile summary; replace timestamp-only agreement submission with versioned acceptance. |
| `lib/provider/dio_provider.dart` | Handle `CONSENT_REQUIRED` once per session through provider state. Keep `401` refresh unchanged. Do not auto-retry a mutation after agreement. |
| `lib/router/router.dart` | Central router gate for all authenticated business navigation, including deep links. Preserve a pending safe destination, avoid duplicate consent pages, and avoid redirect loops. |
| `lib/pages/home_page.dart` | Remove the timestamp-only prompt once central routing owns enforcement. |
| `lib/pages/user_consent_page.dart` | Show version/title; load the pinned Cloudflare URL, enable Agree only for that loaded document after completion, prevent duplicate submission, handle stale-version reload, and keep confirmed refusal/sign-out. |
| `lib/shared/widgets/recoverable_webview.dart` | Add the minimal load/navigation/bridge hooks needed without regressing other documents. Restrict the consent view to the trusted document origin; open external links outside it. Do not send App bearer tokens to R2 or grant camera/microphone permissions for reading consent. |
| `lib/pages/sign_in_page.dart`, `lib/pages/mine_page.dart` | Display the published document in read-only mode; viewing alone never creates acceptance. |
| `lib/service/user_sse_service.dart`, sync providers | React to consent-required responses/controls without infinite reconnect or token-refresh attempts; restart after acceptance. |
| App lifecycle/session coordination | Check after login and on foreground resume. Stop protected preload/background work while gated and invalidate protected cached UI when a new requirement appears. |

Unknown/loading/error consent state must not briefly expose business screens when enforcement is known to be enabled. A failed document load disables Agree and offers retry/sign-out. Cached content may be displayed only for the exact immutable version; cached state does not authorize offline bypass. Reading completion controls UI behavior, while only a successful server acceptance clears the gate.

## 7. Rollout and data migration

1. Implement schema/APIs with enforcement disabled; generate and review environment-specific migrations. Do not migrate configured databases or upload/publish real documents as part of planning.
2. Configure R2 draft isolation, delivery domain, and server-side namespaces. Upload a test draft, preview it, and verify delivery/hash without publishing it to users.
3. Release the updated Flutter client with version-aware status/acceptance and global gating. Keep the public document URL, but retire the timestamp-only endpoint; versionless clients require an update.
4. Upload and publish the initial version for each intended environment, then exercise status and acceptance in development/staging. Local/development agreement content currently differs from production; import the correct text into each isolated environment.
5. Confirm minimum supported App-version/update handling before enabling enforcement. If no upgrade mechanism exists, implement one or explicitly arrange retirement of versionless clients first. A server-only switch would otherwise strand old Apps on their existing timestamp flow.
6. Enable enforcement through the audited policy switch. **Default: every existing user without a versioned acceptance must explicitly agree**, including all users whose only former evidence was a legacy timestamp. Do not fabricate historical version acceptances from those timestamps.
7. For every later release: upload → preview → verify → publish. With enforcement enabled, users who accepted the previous version are gated on their next check; users who missed several releases agree only to the current version.
8. Monitor acceptance errors, stale-version conflicts, failed document loads, and unexpected gate hits on exempt routes. Disabling enforcement is an explicit audited incident action; it does not erase publication or acceptance records. Correct document content by publishing a new version.

Plan migration files for each environment only when implementing/deploying there. Cloudflare document publication is separate from code deployment and must be explicit; never auto-publish from a schema migration or application startup.

## 8. Implementation sequence and validation

1. Backend schema, inferred types, relations, repositories, transaction invariants, and R2 draft/public object handling.
2. Admin router/controller/service and Zod validation; Swagger; FE-only management handoff.
3. App current/status/accept endpoints, retirement of the legacy endpoint, and error codes; separate Flutter handoff.
4. Central enforcement and route/exemption audit, including webhook and SSE behavior.
5. Flutter provider/models, router gate, WebView, lifecycle, Dio/SSE handling, and read-only views.
6. Disposable integration tests, Flutter tests, staging rehearsal, then controlled rollout.

Backend checks: `npm run build` plus a new `test:user-consent` disposable-database suite integrated with `src/tests/runTestSuite.ts`. Mock R2 for routine tests; perform a separate development storage smoke test before publishing real content.

Required backend scenarios:

- Only platform admins can upload/preview/publish/change enforcement; drafts never leak through public metadata or delivery.
- HTML limits/encoding/type, unknown fields, immutable object keys, conditional-create conflict, and cleanup after upload/copy/DB failure.
- New user, user without versioned acceptance, current acceptance, later publication, multiple missed versions, and disabled/uninitialized enforcement.
- Version/hash tampering, foreign policy/version, client user/time fields, idempotent repeat acceptance, and concurrent acceptance/publication with deterministic ordering.
- Stale admin revision, double publish/retry, historical-version reactivation rejection, and correction as a new version.
- Old JWT/new policy, admin immunity, public metadata, missing users, endpoint exemption coverage, logout cleanup, webhook/worker continuity, and SSE revocation within the selected bound.
- Legacy document URL and retired versionless endpoint returning 404 before/after enforcement; normal environment and accelerated development content stay distinct.
- Error codes survive the production serializer; no business side effects on `CONSENT_REQUIRED`.

Flutter checks: `flutter analyze`, focused provider/router/widget tests, and generated-code checks where applicable. Cover deep links and non-Home entry, app resume, parallel `403`s, account switching/sign-out, stale document submission, read-only viewing, failed loading/retry, disabled Agree, double taps, navigation origin restrictions, and SSE pause/resume. Existing `401` refresh and unrelated WebView flows must remain working.

Acceptance criteria: publishing v2 immediately invalidates v1-only authorization at the next backend check; App routes the user to v2; only explicit successful v2 acceptance restores normal foreground access; the v1 record/document remains intact; callbacks and admin APIs keep working.

## 9. Decisions before rollout

Confirmed: admin-uploaded HTML with explicit publication; R2 stores documents; backend and Flutter both participate in enforcement.

Recommended defaults in this plan: one `zh-TW` agreement, immediate publication, all existing users re-consent at first enforcement, no scheduled releases, 2 MiB upload cap, read-completion UI retained, and no automatic replay of failed business mutations.

Deployment prerequisites to resolve during implementation: production consent delivery domain, the minimum supported Flutter release/update mechanism, and the exact initial document approved for each environment. These do not prevent implementing the schema/API/Flutter flow or reviewing this plan.
