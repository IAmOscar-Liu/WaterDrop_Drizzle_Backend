# Development consent rollout — 2026-12-02

The development database was initialized from the currently published local agreement `2026-12-02.3` (version ID `a70ad93b-3668-4803-908f-a7087323e9c9`). Its immutable R2 bytes and public URL were verified before publication. Enforcement is enabled; 112 App users had zero acceptances for that version. No acceptance records were fabricated, copied from the old timestamp, reset, or deleted. Future App users also require an explicit acceptance.

See [verification receipt](USER_CONSENT_DEVELOPMENT_ROLLOUT_2026-12-02.json).

## Migrations

- `npm run db:migrate`: local is current through `0129_brainy_talos.sql`.
- `npm run db:migrate:development`: applied `drizzle/dev/0077_eager_slyde.sql`, adding consent tables and chat replies.
- Development migration is intentionally **expand-only**. It retains `users.terms_accepted_at` so the currently deployed older backend remains compatible during rollout. The new backend ignores that column.
- The dev migration and snapshot were generated with Drizzle from a temporary copy of the current schema containing that one legacy nullable timestamp field. Temporary files were removed; generated snapshots were not hand-edited. The dev snapshot accurately records this transitional schema.
- Local migration `0128_fluffy_madelyne_pryor.sql` already removes the column locally. A later dev cleanup migration may remove it after verifying the old backend is no longer running. Do not generate/apply that cleanup before deployment.
- No staging or production migration/data changes were made.

## Initialization command

```bash
npx tsx src/scripts/initializeDevelopmentConsent.ts \
  --version-id=a70ad93b-3668-4803-908f-a7087323e9c9 \
  --enable-enforcement
```

The command explicitly reads local/development configurations, requires the current published local version and the dev R2 bucket, verifies storage/public document hashes, and initializes publication/enforcement atomically with system audit events. It refuses to replace an existing different dev policy. Re-running against the same version preserves any acceptances created since rollout; it does not repeatedly force users to agree again. To require a fresh agreement later, publish a new version through admin APIs.

Local account IDs are not copied into dev actor foreign keys; initialization is attributed to the system (null actor).

## Deployment prerequisite

At preparation time `GET https://dev-api.waterdropping.com/api/user-consent/current` returned 404: the VM still ran the older backend. Database initialization alone cannot enforce an agreement in that running process. Deploy/restart the merged development backend and verify the endpoint returns the required version with `enforcementEnabled: true`, then distribute the updated Flutter build. Staging and production remain outside this rollout.

Old Flutter builds have no versioned acceptance UI; once backend enforcement is deployed, App clients must use the updated build to continue. Admin/seller/employee accounts remain exempt from App consent enforcement.
