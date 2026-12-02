# Flutter versioned user consent integration

Date: 2026-12-02. Backend branch: `feat/user-consent-management`.

Backend and Flutter implementations are ready on their respective `feat/user-consent-management` branches. The Flutter implementation and validation notes are in `/Users/oscar/Desktop/my_code/flutter/flutter_ad_ecommerce/doc/FLUTTER_USER_CONSENT_API_CHANGES.md`. Local enforcement was enabled for App testing on 2026-12-02 (policy revision 2); Oscar Lo requires acceptance of the current version. Other environments remain unchanged. The legacy `users.terms_accepted_at` column and response field have been removed; acceptance comes exclusively from `user_consent_acceptances`.

## Endpoints

App routes use `/api/user-consent/**`, never `/api/admin/**`. Flutter reads `enforcementEnabled` and the user's `requiresConsent` from status; it does not set the global enforcement switch. Only the management FE, authenticated as a platform admin, can change that switch through `PUT /api/admin/user-consent/enforcement`. No App endpoint may enable or disable enforcement.

| Endpoint | Auth | Response `data` |
| --- | --- | --- |
| `GET /api/user-consent/current` | Public | `{ policyRevision, enforcementEnabled, currentVersion }`, no user state or drafts |
| `GET /api/user-consent/status` | App bearer token | Policy plus `{ requiresConsent, acceptedVersionId, acceptedAt }` |
| `POST /api/user-consent/accept` | App bearer token | Fresh status after successful acceptance |

Backend account tokens are rejected for status/accept. Metadata uses `Cache-Control: no-store`. `currentVersion` may be null before initialization, only with enforcement disabled. Current version metadata contains `id`, `version`, `title`, `locale`, `documentUrl`, `documentSha256`, `byteSize`, `contentType`, creation/publication times and actor IDs; storage keys/encryption keys are never returned.

Acceptance body is strict and all three fields are required:

```json
{
  "versionId": "<currentVersion.id>",
  "documentSha256": "<currentVersion.documentSha256>",
  "agreed": true
}
```

Never send a user ID or timestamp. Backend derives identity from authentication and uses server acceptance time. Duplicate acceptance preserves the original time. Acceptance checks the exact current version/hash while holding a publication-conflicting database lock.

Example status `data` excerpt:

```json
{
  "policyRevision": 2,
  "enforcementEnabled": true,
  "requiresConsent": true,
  "currentVersion": {
    "id": "<uuid>",
    "version": "2026-12-02.1",
    "title": "水滴平台服務條款與會員積點回饋協議",
    "locale": "zh-TW",
    "documentUrl": "https://<configured-r2-public-domain>/consent/local-development/published/<uuid>/<sha256>.html",
    "documentSha256": "<64 lowercase hex characters>",
    "publishedAt": "<ISO-8601>"
  },
  "acceptedVersionId": null,
  "acceptedAt": null
}
```

`acceptedVersionId` and `acceptedAt` identify the latest historical versioned acceptance, or null. They may refer to an older version. Use `requiresConsent`, not timestamp comparison or lexical version ordering, to decide access. If another publication races immediately after acceptance, a successful accept response can already report a new required version; stay gated and load it.

## Login and profile compatibility

`POST /api/auth/login` retains `data.user`, `data.token`, and `data.isNewUser`; `data.user.consent` now contains the status above. `GET /api/auth/profile` retains its user fields and adds `data.consent`. Both responses are no-store. The user object no longer contains `termsAcceptedAt`; Flutter removes that property from `AccountInfo`.

`GET /api/file/user-consent` stays public. Once initialized it returns an uncached temporary redirect to the current published R2 HTML. Before initialization only, it retains the existing environment-specific local HTML fallback. Sign-in/Mine read-only links continue working and never create acceptance.

`POST /api/auth/terms-accepted-at` is removed and returns `404` regardless of enforcement. Always use `POST /api/user-consent/accept` with the displayed version ID/hash and explicit agreement.

## Flutter implementation

Project: `/Users/oscar/Desktop/my_code/flutter/flutter_ad_ecommerce`.

1. Add consent models/provider and parse the login/profile `consent` summary. Check after login and on foreground resume. Session-generation guards must prevent old responses from changing a different user's state.
2. The Home-only null-timestamp prompt is replaced by a central gate inside the authenticated `RootLayout`. The matched business navigation subtree is not mounted while gated, preserving the current deep-link URL and route extras. Unknown/loading/error states cannot expose business content; pending notification taps resume after consent clears.
3. Load the immutable `currentVersion.documentUrl`, not the moving legacy alias, in the acceptance WebView. Keep the version/hash pinned while reading. Register `complete-reading` before navigation. HTML contains only text/CSS, so Flutter injects its own reading observer. Reading completion is only a UI condition; explicit server acceptance is required.
4. Restrict WebView navigation to the trusted document origin, open external links outside it, and do not send the App bearer token to R2. Do not grant microphone/camera permissions for consent documents. Disable Agree after failed navigation, document/version changes, and during submission.
5. Submit the pinned version/hash. Leave the gate only when the returned `requiresConsent` is false. On stale-version conflict reset reading progress and reload the current document. Preserve confirmed refusal/sign-out.
6. In Dio, handle `403 CONSENT_REQUIRED` by updating consent state and routing once. Do not treat it as expired auth, repeatedly refresh the token, automatically replay mutations, or stack duplicate consent pages. Existing `401` refresh handling remains intact.
7. In `lib/service/user_sse_service.dart`, decode consent failures before generic forbidden handling. On an initial `403` body with `CONSENT_REQUIRED`, or an open stream control below, pause reconnect and enter the consent gate. Restart streams after successful agreement. Maintain cursor/replay semantics.

```text
event: stream.reset
data: {"reason":"consent_required"}
```

The backend checks open notification/chat streams at the poll boundary (normally each second) and before events. Enforcement changes affect the next authorization check; they do not roll back an in-flight request.

## Errors and backend exemptions

- `403 CONSENT_REQUIRED`: fetch status and gate. Never automatically replay the failed business action.
- `409 CONSENT_VERSION_CHANGED`: current version/hash no longer matches; refetch and require explicit agreement to the new version.
- `503 CONSENT_UNAVAILABLE`: keep the gate closed, offer retry/sign-out.
- `400 VALIDATION_FAILED`: invalid payload/hash/UUID/false agreement or unexpected fields.
- `401`: normal authentication handling.

While gated, own-profile GET, consent status/accept, logout device-token deletion, and system info/support/bank-list remain reachable. Login and public document metadata/loading are outside the gate. Business requests and shared uploads are blocked when enforcement is enabled. Admin APIs and existing provider callbacks/jobs continue independently.

## Release and tests

Release the updated Flutter client before enabling the admin enforcement switch. Users without versioned acceptance must explicitly accept the current required version. Older versionless Apps must be retired/upgraded first to avoid a blocked screen they cannot resolve. Development and staging databases have not been migrated in this pass; their uploaded R2 files alone do not activate a policy.

Run `flutter analyze` and targeted provider/router/widget tests: initial consent, new publication with the same access token, non-Home/deep-link entry, resume, parallel failures, session switch, stale acceptance, repeated Agree, refusal, failed HTML load/retry, read-only viewing, origin restrictions, legacy upgrades, and stream pause/restart. Also preserve existing auth-refresh and other WebView tests.

## Flutter validation completed

Using the repository-pinned Flutter 3.38.1 SDK, the full Flutter suite passed with 487 tests and 2 skipped, including 19 consent tests. Targeted analysis of the changed code reports no issues. Project-wide analysis retains 42 pre-existing findings in unchanged files. Native Android/iOS WebView behavior still needs a device smoke test. No additional database migrations were run during Flutter implementation. Local enforcement was subsequently enabled for testing; remote environments were not changed.

Consent screen fixes: explicit dark-surface text/button contrast; native-controller identity matching across plugin wrappers; DOM scroll-position fallback alongside the reading observer. The uploaded HTML/version remains unchanged. Recreate the WebView with a hot restart when testing these fixes.

Script-free documents: the duplicate native title/version instruction above the WebView is removed. Reading detection is injected by Flutter; published HTML contains no JavaScript. Script-free content is published as a new immutable version, with old versions preserved. Legacy Apps relying on an HTML-embedded callback require an update before using these documents.

The script-free local version is `2026-12-02.aeaa7d26452c` (`policyRevision: 3`, enforcement enabled). Dev/local and staging uploads were verified against their hashes and compared with the old documents after script removal; all text and CSS are unchanged. Only local DB publication changed. See `docs/operations/USER_CONSENT_TEXT_CSS_UPLOAD_2026-12-02.json` for object URLs and publication metadata.

Legacy timestamp removal validation: local migration `0128_fluffy_madelyne_pryor.sql` applied successfully. The dropped column is absent, and a before/after digest of all consent policies, versions, acceptances and audit events is identical. Local enforcement stays enabled at revision 3. Backend build, consent integration and API end-to-end tests passed; Flutter full suite remains 487 passed/2 skipped and targeted analysis is clean. Remote databases were not migrated.
