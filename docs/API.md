# OSS HTTP API (minimal route list)

Default server: `server/index.oss.js`. All instance-scoped routes require a valid `{slug}` that matches an `instances.slug` row.

Prefix legend:

- **Global** `{origin}/api/...`
- **Instance** `{origin}/{slug}/api/...`

## Global

| Method | Path | Purpose |
|--------|------|---------|
| GET | `/api/health` | Liveness |
| GET | `/api/status` | Postgres probe (no billing probes) |
| GET | `/api/platform/public-config` | Login page branding |
| GET | `/api/platform/session` | Current platform user |
| POST | `/api/platform/register` | Email register |
| POST | `/api/platform/bootstrap` | First user when DB empty |
| POST | `/api/platform/login/email` | Email login |
| POST | `/api/platform/login/totp` | TOTP step-up |
| POST | `/api/platform/logout` | End platform session |
| POST | `/api/platform/password/forgot` | Logged reset code (no SMTP) |
| POST | `/api/platform/password/reset` | Complete reset |
| POST | `/api/platform/password/change` | Change password |
| GET | `/api/platform/google/login` | Google OAuth start |
| GET | `/api/platform/google/callback` | Google OAuth callback |
| GET | `/api/platform/github/login` | GitHub OAuth start |
| GET | `/api/platform/github/callback` | GitHub OAuth callback |
| GET/POST | `/api/platform/totp/*` | Account TOTP setup |
| GET/POST/DELETE | `/api/platform/webauthn/*` | WebAuthn credentials |
| GET/DELETE | `/api/platform/sessions/*` | Session list / revoke |
| PUT | `/api/platform/theme` | Account light/dark/compact sync |
| GET/POST/PATCH/DELETE | `/api/platform/instances/*` | CRUD queues, Spotify connect per queue |
| GET/PUT/PATCH/DELETE | `/api/platform/account/*` | BYOK Spotify, platform settings, env editor |
| GET/POST/PATCH | `/api/platform/releases/*` | GitHub release check, acknowledge, update trigger |
| POST | `/api/platform/releases/github-webhook` | Optional release webhook (raw body) |

## Instance (guest + admin)

Mounted under `/{slug}/api` after `instanceResolver`.

### Guest-facing

| Method | Path | Purpose |
|--------|------|---------|
| POST | `/fingerprint/generate` | Device id + cooldown state |
| POST | `/fingerprint/validate` | Validate fingerprint |
| GET | `/config/public` | Public config, themes, donation flags |
| GET | `/queue/current` | Queue snapshot |
| POST | `/queue/search` | Spotify search |
| POST | `/queue/add` | Add track (grace period flows) |
| GET/POST | `/queue/pending/:id`, `/queue/confirm/:id`, `/queue/cancel/:id` | Grace period |
| POST | `/queue/vote` | Up/down votes |
| GET | `/queue/votes` | Vote totals |
| GET | `/now-playing` | Now playing + lyrics metadata |
| GET | `/github/login`, `/github/callback`, `/github/status` | Guest GitHub OAuth |
| GET | `/google/login`, `/google/callback`, `/google/status` | Guest Google OAuth |
| POST | `/prequeue/submit` | Prequeue request |
| GET | `/song-lists/guest/browse` | Browse lists |
| POST | `/song-lists/guest/request` | Request a song |
| GET | `/guest-local-auth/status` | Local guest auth enabled |
| POST | `/guest-local-auth/register`, `/login` | Local guest accounts |
| GET | `/guest/host-access` | Host admin chip visibility |
| GET/POST | `/oauth-link-consent/*` | OAuth link consent |

### Instance admin (session or legacy admin password)

| Method | Path | Purpose |
|--------|------|---------|
| POST | `/admin/login`, `/admin/logout` | Legacy admin auth |
| GET | `/admin/session` | Admin session state |
| GET/PUT | `/admin/env` | Instance env (legacy tab) |
| GET | `/admin/devices`, `/admin/devices/:id` | Devices |
| POST | `/admin/devices/*` | Block, cooldown reset |
| GET/POST/DELETE | `/admin/banned-tracks` | Bans |
| GET | `/admin/client-url`, `/admin/stats` | URLs and stats |
| POST | `/admin/reset-all-data` | Danger zone |
| GET/POST | `/admin/live-queue/*` | Live queue control |
| GET/POST/DELETE | `/admin/song-lists/*` | Playlists, imports, requests |
| GET/POST/DELETE | `/admin/guest-allowlist` | Guest allowlist |
| GET/PUT | `/config`, `/config/:key` | Instance configuration |
| GET | `/auth/authorize`, `/auth/callback`, `/auth/status` | Spotify connect (instance) |
| POST | `/auth/disconnect` | Disconnect Spotify |
| GET/POST | `/prequeue/pending`, `/prequeue/approve/:id`, `/prequeue/decline/:id` | Prequeue moderation |

## Not available in OSS default build

| Area | Note |
|------|------|
| `/api/v1/{slug}/*` | Public API v1 (integrators) |
| Integrator guest-auth handoff | `/{slug}/guest-auth` |
| Billing webhooks | Removed |

Returns **404** from `index.oss.js` for `/api/v1` and SaaS-only marketing/legal page paths (see [ACCESS_FLOWS.md](./ACCESS_FLOWS.md)).