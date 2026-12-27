# OSS access flows (minimal)

Single-origin path layout for the default self-host entry (`server/index.oss.js`, `npm start`). Replace `{origin}` with your `PUBLIC_ORIGIN` and `{slug}` with the queue id chosen at create time.

## Site root

`{origin}/` redirects to the default queue chosen on the dashboard, or the oldest active queue. With no active queue it redirects to `{origin}/account/`.

## Host account

| Flow | URL |
|------|-----|
| Entry (redirects by session state) | `{origin}/account/` |
| Create admin account (fresh install only) | `{origin}/account/setup` |
| Sign in | `{origin}/account/login` |
| Two-factor step | `{origin}/account/login/totp` |
| Security key step | `{origin}/account/login/security-key` |
| Forgot password | `{origin}/account/forgot-password` |
| Reset password (log code or `?token=` email link) | `{origin}/account/reset-password` |
| Dashboard (list queues, default queue for site root) | `{origin}/account/dashboard` |
| Create queue | `{origin}/account/create` |
| System settings | `{origin}/account/settings?p={page}&s={section}`, defaulting to `p=spotify` |
| Security shortcut | `{origin}/account/security` redirects to `/account/settings?p=security` |
| Updates and release notes | `{origin}/account/updates` |

Each install has one admin account. With no users in the database, `/account/` opens `/account/setup`. Once any user exists, `/account/setup` redirects to sign-in and the server rejects further account creation. Installs that already have several users keep all of them working.

Passwords need at least 8 characters. Queues, Updates and Settings navigation only appears after sign-in. Signed-out visitors to a protected account page go to `/account/login?next=...` and return there after signing in.

Google and GitHub sign-in buttons appear only when those apps are configured. They sign in only an account that was linked in **System settings > Linked services**, and never create a new one. Linking returns to `/account/settings?p=linked-services&s={provider}` with `linked` or `error`.

Sign-in continues to `/account/login/totp` when 2FA is on, then `/account/login/security-key` when a security key is registered. `next` and `admin` return targets survive every step, including Google and GitHub sign-in. **Back to sign in** abandons a pending step.

System settings pages and sections:

| `p` | `s` |
|-----|-----|
| `spotify` | `credentials`, `queues` |
| `linked-services` | `google`, `github` |
| `security` | `password`, `totp`, `security-keys` |
| `sessions` | none |
| `oauth` | `google`, `github`, `discord` |
| `email` | `smtp` |
| `host` | `server`, `startup` |
| `accessibility` | `display` |

Each provider has one fixed callback, `{origin}/api/oauth/google/callback`, `{origin}/api/oauth/github/callback` and `{origin}/api/oauth/discord/callback`. Server-side state records whether the flow is account sign-in, account linking or guest sign-in for a queue, and returns the visitor to the matching page.

Spotify connections for every queue return to `/api/platform/account/spotify/callback` on `PUBLIC_ORIGIN`. Spotify only accepts HTTPS or loopback HTTP, so a plain HTTP origin uses `127.0.0.1` as the callback host. When the browser is on a non-loopback address, Connect Spotify opens the queue admin's **Spotify** tab, where the owner can paste the loopback address Spotify redirected to.

Redirect URIs and scopes are in [OAUTH.md](./OAUTH.md). Platform session APIs live under `{origin}/api/platform/*` (see [API.md](./API.md)).

## Guest queue (per instance)

| Flow | URL |
|------|-----|
| Queue a song | `{origin}/{slug}` |
| Bigscreen / party display | `{origin}/{slug}/bigscreen` (`/display` still works) |
| Song lists (when enabled) | `{origin}/{slug}/songs` |

Instance APIs: `{origin}/{slug}/api/*`.

An unknown `{slug}` on any of these pages or on `{origin}/{slug}/admin` shows a **Queue not found** page. The production server returns HTTP 404 for it. A disabled queue shows **Queue unavailable**.

Guests are identified by an `HttpOnly` `fingerprint_id` cookie. It is marked `Secure` only on HTTPS connections, so it also works over plain HTTP on a local network.

The guest page checks access in this order:

1. **Sign in to continue** when the queue requires Google, GitHub or Discord, or one of several providers. Signing in creates or extends a guest identity and starts a guest session for that queue.
2. **Invite only** when the allowlist is on and the guest is not on it. The guest can send an access request.
3. **What should we call you?** when a display name is required and missing.

When Spotify is not set up, not connected or rejecting its credentials, the guest page explains that the queue is not ready. The host also sees a link to fix it.

Guest footer in the default OSS build shows GitHub only. Terms, privacy, and contact mailto links are not shipped (`OSS_GUEST_LEGAL_FOOTER` is off by default).

The guest header links to `{origin}/{slug}/bigscreen`. When the whitelist or blacklist is visible to guests, the queue form links to `{origin}/{slug}/songs`.

When this device has an authenticated **host session** for `{slug}`, the guest header also links to `{origin}/{slug}/admin`, `{origin}/account/dashboard` and `{origin}/account/settings`. Otherwise those links stay hidden.

## Instance admin

| Flow | URL |
|------|-----|
| Admin shell | `{origin}/{slug}/admin` |
| Page and section | `{origin}/{slug}/admin?p={page}&s={section}`, defaulting to `p=spotify` |
| Signed-out visitor | Shows **Instance admin** with a **Sign in** link to `{origin}/account/login?admin=/{slug}/admin?...` and returns after sign-in |
| Signed in as another account | Offers **Use a different account** or **Go to dashboard** |

Instance admin uses the same account session as `/account`. Only the owner of `{slug}` can open it. Logging out in instance admin ends the account session. The admin header links back to `{origin}/{slug}`, and the sidebar has **Dashboard** (`{origin}/account/dashboard`) and **System settings** (`{origin}/account/settings`) links.

Admin pages and sections:

| `p` | Page | `s` |
|-----|------|-----|
| `spotify` | Spotify | none |
| `queue` | Live queue | `now-playing`, `upcoming` |
| `qr` | QR Code | none |
| `prequeue` | Prequeue | none |
| `devices` | Devices | none |
| `allowlist` | Whitelist | `add`, `requests`, `entries` |
| `songs` | Song rules | `whitelist` (default), `blacklist`, `requests` |
| `theme` | Theme | `themes`, `palette` |
| `config` | Configuration | `identity`, `queue`, `guests`, `limits`, `voting`, `content`, `display` |
| `stats` | Statistics | `summary`, `attempts`, `guest-activity`, `peak-hours`, `status-breakdown`, `failure-reasons`, `playback-outcomes`, `top-tracks`, `top-artists`, `top-guests`, `prequeue-funnel`, `votes`, `bans`, `queue-depth` |
| `danger` | Danger zone | `reset-settings`, `clear-data`, `delete` |

An unknown `p` falls back to the default page and an unknown `s` is dropped. Switching pages clears `s`.

Theme and compact mode are shared by `/account`, the guest queue, bigscreen and instance admin.

Dev: Vite admin on port 3002 with the same `/{slug}/admin` path prefix.

## Excluded from default OSS (locked)

Not mounted and not linked in the default UI:

- Public REST API v1 (`/api/v1/*`, integrator keys, hosted `/{slug}/guest-auth` handoff)
- Marketing SPA routes (`/gallery`, `/what-is`, landing funnel pages)
- Host legal policy pages (`/terms`, `/privacy`, `/data-retention`, `/hosting-policy`)

Production server returns 404 for those page paths. Use `npm run start:legacy` only for the historical single-queue SQLite layout; it is not the multi-instance OSS product.

## Demo (GitHub Pages only)

Static demo build: `npm run build:demo`. Not served by the default self-host server. Under `/SpotiQueue/` it serves the guest queue, `/bigscreen`, `/songs` and `/admin/`. The demo admin opens without signing in and has no account pages.

## Related

- [API.md](./API.md) route list
- [OAUTH.md](./OAUTH.md) redirect URIs and scopes
- [QUICKSTART.md](../QUICKSTART.md) setup
- [plans/SAAS_TO_OSS_MIGRATION.md](../plans/SAAS_TO_OSS_MIGRATION.md)