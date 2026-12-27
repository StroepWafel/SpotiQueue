# OSS access flows (minimal)

Single-origin path layout for the default self-host entry (`server/index.oss.js`, `npm start`). Replace `{origin}` with your `PUBLIC_ORIGIN` and `{slug}` with the queue id chosen at create time.

## Host account

| Flow | URL |
|------|-----|
| Login / register | `{origin}/account/login` |
| Dashboard (list queues) | `{origin}/account/dashboard` |
| Create queue | `{origin}/account/create` |
| Account settings (BYOK Spotify, env, OAuth apps) | `{origin}/account/settings` |
| Release checker / updates | `{origin}/account/updates` |

Platform session APIs live under `{origin}/api/platform/*` (see [API.md](./API.md)).

## Guest queue (per instance)

| Flow | URL |
|------|-----|
| Queue a song | `{origin}/{slug}` |
| Bigscreen / party display | `{origin}/{slug}/display` or `{origin}/{slug}/bigscreen` |
| Song lists (when enabled) | `{origin}/{slug}/songs` |
| OAuth link consent | `{origin}/{slug}/oauth/link-consent` |

Instance APIs: `{origin}/{slug}/api/*`.

Guest footer in the default OSS build shows optional donation link and GitHub only. Terms, privacy, and contact mailto links are not shipped (`OSS_GUEST_LEGAL_FOOTER` is off by default).

When this device has an authenticated **host session** for `{slug}`, the guest shell shows a small control linking to `{origin}/{slug}/admin`. Otherwise it stays hidden.

## Instance admin

| Flow | URL |
|------|-----|
| Admin shell | `{origin}/{slug}/admin` |
| Legacy admin password login | Same URL; POST `{origin}/{slug}/api/admin/login` |

Dev: Vite admin on port 3002 with the same `/{slug}/admin` path prefix.

## Excluded from default OSS (locked)

Not mounted and not linked in the default UI:

- Public REST API v1 (`/api/v1/*`, integrator keys, hosted `/{slug}/guest-auth` handoff)
- Marketing SPA routes (`/gallery`, `/what-is`, landing funnel pages)
- Host legal policy pages (`/terms`, `/privacy`, `/data-retention`, `/hosting-policy`)

Production server returns 404 for those page paths. Use `npm run start:legacy` only for the historical single-queue SQLite layout; it is not the multi-instance OSS product.

## Demo (GitHub Pages only)

Static demo build: `npm run build:demo`. Not served by the default self-host server.

## Related

- [API.md](./API.md) route list
- [QUICKSTART.md](../QUICKSTART.md) setup
- [plans/SAAS_TO_OSS_MIGRATION.md](../plans/SAAS_TO_OSS_MIGRATION.md)