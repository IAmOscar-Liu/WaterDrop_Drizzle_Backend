# Waterdrop VM domains and ports

Confirmed by Oscar on 2026-12-02. Production is planned and is not enabled by these changes.

| Environment | This backend | Admin FE | 地平線 FE |
| --- | --- | --- | --- |
| dev | `5001` → `https://dev-api.waterdropping.com` | `9001` → `https://dev-admin.waterdropping.com` | `5000` → `https://dev.waterdropping.com` |
| stg | `4010` → `https://stg-api.waterdropping.com` | `9002` → `https://stg-admin.waterdropping.com` | `3001` → `https://stg.waterdropping.com` |
| prod (planned) | `4000` → `https://api.waterdropping.com` | `9000` → `https://admin.waterdropping.com` | `3000` → `https://waterdropping.com` |

## Backend

`src/index.ts` reads `PORT` from the environment. `.env.development` already uses 5001 and `.env.stg` uses 4010; no backend port change is needed. Local development stays on 4000.

`src/app.ts` now includes the dev-admin and stg-admin HTTPS origins in the credentialed CORS allowlist, alongside the existing 地平線 origins. Bearer Authorization preflights and exposed request/error headers remain supported. Arbitrary origins are not allowed. Production admin origin is not added in this pass.

Dev/stg refresh cookies remain host-only and HTTP-only with `SameSite=Strict`. Admin FE uses same-origin `/api` requests through its server proxy; it does not need a shared parent-domain cookie. No cookie-domain or schema changes are needed for this topology.

## Admin FE

The sibling `waterdrop-admin-client` project uses these commands:

```bash
npm run pm2:dev  # waterdrop-admin-client-dev, port 9001, dist/dev
npm run pm2:stg  # waterdrop-admin-client-stg, port 9002, dist/stg
```

Both environments can run in one checkout without sharing a build directory. Each command builds and starts/reloads only that environment's process. Local PM2 stays on 4173 with `dist/local`; Vite hot-reload commands stay on 5173.

Nginx should forward each admin hostname to its corresponding localhost port. The FE Node server serves SPA routes and forwards `/api` to the corresponding HTTPS API hostname. On the VM, `API_PROXY_TARGET` can optionally point directly to `http://127.0.0.1:5001` or `http://127.0.0.1:4010` instead.

Use separate dev/stg checkouts if builds may run simultaneously; their TypeScript build cache is shared within a checkout even though output folders and running servers are separate.

## Deployment status

These are repository configuration changes, not confirmation of the live Nginx/PM2 state. No VM files, processes, remote database migrations, or production services were changed. The target backend still needs the consent-management deployment and its environment-specific database migrations before the new admin screens can be used.
