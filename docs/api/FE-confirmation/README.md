# FE confirmation package

Last updated: 2026-12-10

For the recent product, advertisement and chatroom changes, send FE these two
seller/admin-web documents:

- [Simple FE developer guide](FE_API_GUIDE.md) — behavior and endpoint overview, without implementation code.
- [Complete AI implementation reference](FE_API_IMPLEMENTATION_REFERENCE.md) — payloads, responses, limits, retries, synchronization and acceptance criteria.

Swagger at `/api-docs` is the executable reference for `/api/admin/**` APIs.
The remaining files in this folder cover separate historical features; they are
not required to share this consolidated handoff.

## Current status

| Scope | Status | FE action |
| --- | --- | --- |
| Original checklist Section 1 | Implemented and tested | Migrate to the documented canonical routes. |
| Original checklist Section 2 | Implemented and tested | Apply the confirmed request, auth, permission, and response changes. |
| Coin ledger and refund changes | Implemented and tested | Update admin accounting/refund screens and Flutter ad/treasure-box handling. |
| Original checklist Section 3 — seller withdrawal | **Pending** | Do not integrate or expose withdrawal UI yet; no withdrawal API exists. |

Section 3 remains pending because seller settlement timing, late refunds,
fees, bank verification, historical balances, and payout execution still need
business decisions. Its engineering proposal remains outside this FE package
at `docs/plans/ADMIN_SECTION_3_WITHDRAWAL_PLAN.md`.

Latest seller finance implementation (2026-11-17): [賣家收益、存提申請與廣告自動補款](SELLER_EARNINGS_AND_AD_AUTOMATION.md) — separate revenue wallet, request review, batch ads and event-driven refill; not deployed. This supersedes the historical Section 3 pending status below for this branch.

## Admin web FE — recommended reading order

User consent management (2026-12-02): [用戶同意書管理](ADMIN_USER_CONSENT_API_CHANGES.md) — platform-admin HTML upload, sandboxed preview, explicit publication, revision checks and enforcement control. Local migration and initial publication completed; enforcement disabled. Remote database rollout remains pending.

Account deletion update (2026-11-24): [帳號軟刪除權限更新](ACCOUNT_SOFT_DELETE_API_CHANGES.md) — admins may soft-delete sellers/employees; sellers may delete only their own employees. Parent seller deletion blocks employee access and preserves business history. Pending deployment.

Category safety update (2026-11-24): [分類軟刪除與同名恢復](CATEGORY_SOFT_DELETE_AND_RESTORE.md) — lists exclude deleted categories; creating an existing name restores the same ID; soft deletion preserves product associations. Pending deployment.

Latest product deletion fix (2026-11-16): [商品刪除 API 修正通知](ADMIN_PRODUCT_DELETION_API_CHANGES.md) — permanent deletion route removed; soft deletion restricted to platform admins. Pending deployment.

1. [Original confirmation checklist](ADMIN_FE_CONFIRMATION_CHECKLIST.md) —
   status of Sections 1–3 and replacements for old route names.
2. [Section 1 API update](ADMIN_SECTION_1_UPDATE_2026-09-16.md) — subaccounts,
   categories, product deletion, dashboards, reports, wallet summaries, and
   sidebar counts.
3. [Section 2 API update](ADMIN_SECTION_2_UPDATE_2026-09-16.md) — authentication,
   registration, avatar, account filters, ad permissions, shipping fee, and
   push notification changes.
4. [Account wallet and ad funding](ADMIN_ACCOUNT_WALLET_UPDATE_2026-09-16.md) —
   exact wallet amounts, admin credits, idempotency, and wallet-to-ad funding.
5. [Coin ledger and refund update](ADMIN_COIN_LEDGER_REFUND_UPDATE_2026-09-15.md) —
   ad accounting, lifecycle, seller returns, financial close, balance
   transfer, and refund changes.
6. [Detailed admin refund API](ADMIN_REFUND_API.md) — complete refund request,
   update, logs, fractional-TWD conversion, and response fields.

## Flutter/app FE

1. [Inactive product and variant update](FLUTTER_INACTIVE_PRODUCT_VARIANT_UPDATE_2026-09-17.md) —
   product availability, automatic cart cleanup, collection behavior, and
   checkout error handling.
2. [Flutter coin-ledger API changes](FLUTTER_COIN_LEDGER_API_CHANGES.md) — ad
   assignment, video completion, treasure-box deadlines, order coin use, and
   refund behavior.
3. [Flutter API enums](FLUTTER_API_ENUMS.md) — shared enum values and client
   model guidance.

## Important boundaries

- Admin Swagger intentionally exposes only `/api/admin/**` endpoints.
- Flutter/app endpoints are documented here rather than added to admin
  Swagger.
- Currency and coin-ledger decimal strings must not be converted through
  JavaScript floating-point arithmetic for accounting calculations.
- Existing `/ad-revenue/*` route names were not recreated. Use the documented
  `/account-wallet/*` and `/advertisement/*` replacements.
- Seller withdrawal remains unavailable; the reserved
  `/ad-revenue/withdrawal` and `/ad-revenue/withdrawals` routes do not exist.

## Verification

The implemented Sections 1 and 2, wallet/ad funding, admin refund, coin-ledger
API flow, and scheduled accounting jobs are covered by the disposable
PostgreSQL suite run through `npm test`.
