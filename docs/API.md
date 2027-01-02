# OSS HTTP API (minimal route list)

Default server: `server/index.oss.js`. All instance-scoped routes require a valid `{slug}` that matches an `instances.slug` row.

Prefix legend:

- **Global** `{origin}/api/...`
- **Instance** `{origin}/{slug}/api/...`

## Global

| Method | Path | Purpose |
|--------|------|---------|
| GET | `/api/health` | Liveness. `{ ok, maintenance, mode, hardened, origin }` |
| GET | `/maintenance.html` | Maintenance page. While `.maintenance` exists or `MAINTENANCE_MODE=1`, API calls return 503 `maintenance` and pages redirect here |
| GET | `/api/status` | Status report for the database, SMTP, OAuth apps and built frontends |
| GET | `/api/public/root-redirect` | `{ redirect }` target for the site root |
| GET | `/api/platform/public-config` | Password minimum, remember days, reset delivery, configured OAuth providers |
| GET | `/api/platform/session` | Current platform user, or `bootstrapAllowed` when signed out |
| POST | `/api/platform/bootstrap`, `/api/platform/register` | Create the single admin account. 403 `account_exists` once any user exists |
| POST | `/api/platform/login/email` | Email login |
| POST | `/api/platform/login/totp` | TOTP step-up with `code` and `totpChallenge` |
| POST | `/api/platform/login/cancel` | Abandon a pending second-factor step |
| POST | `/api/platform/logout` | End platform session |
| POST | `/api/platform/password/forgot` | Email reset link with SMTP, otherwise a logged reset code. Returns 429 when the daily email or hourly code limit is reached |
| POST | `/api/platform/password/reset` | Complete reset |
| POST | `/api/platform/password/change` | Change password |
| GET | `/api/platform/google/login` | Google OAuth start with `remember` and `next`. `link=1` links Google to the signed-in account |
| GET | `/api/platform/github/login` | GitHub OAuth start with `remember` and `next` |
| GET | `/api/oauth/google/callback` | Shared Google OAuth callback for guests and the account |
| GET | `/api/oauth/github/callback` | Shared GitHub OAuth callback for guests and the account |
| GET | `/api/oauth/discord/callback` | Discord OAuth callback for guests |
| GET/POST | `/api/platform/totp/*` | Account TOTP status, setup, enable and disable. Disabling needs `password` and `code` |
| GET/POST/DELETE | `/api/platform/webauthn/*` | WebAuthn credentials. Removal needs `password` and, with 2FA, `code` |
| POST | `/api/platform/login/webauthn/options`, `/verify` | Security key sign-in step |
| GET/POST/DELETE | `/api/platform/sessions/*` | Session list / revoke |
| PUT | `/api/platform/theme` | Account light/dark/compact sync |
| GET/POST/PATCH/DELETE | `/api/platform/instances/*` | CRUD queues, Spotify connect per queue. `PATCH /api/platform/instances/:slug` takes `displayName` and/or `slug` |
| GET/PUT | `/api/platform/instances/preferences/default-queue` | Default queue for the site root |
| GET/PUT/DELETE | `/api/platform/account/spotify/credentials` | Spotify app credentials for the account |
| GET | `/api/platform/account/spotify/callback` | Spotify OAuth callback for every queue |
| GET/PATCH | `/api/platform/account/settings/platform` | OAuth apps, SMTP and host settings. An empty value clears a saved override |
| GET | `/api/platform/account/linked-services` | Linked Google and GitHub accounts |
| GET | `/api/platform/account/github/link` | Start linking GitHub |
| DELETE | `/api/platform/account/google`, `/api/platform/account/github` | Unlink a provider with `password` and, with 2FA, `code` |
| GET | `/api/platform/releases/status` | Running version, GitHub releases, unread notes and updater state. `refresh=1` bypasses the cache |
| GET | `/api/platform/releases/updater` | Updater state and the last update run |
| POST | `/api/platform/releases/acknowledge` | Mark release notes up to `tag` as read |
| PATCH | `/api/platform/releases/settings` | `uiUpdateEnabled`, `autoUpdateEnabled`, `trackMainEnabled`, `fakeUpdateEnabled` and `webhookSecret` |
| POST | `/api/platform/releases/trigger-update` | Install the latest release, or `main` when tracking it. With the developer fake-update setting on, run a test update that leaves the current version installed |
| POST | `/api/platform/releases/github-webhook` | GitHub push webhook for `main` (raw body, signed with the webhook secret) |

## Instance (guest + admin)

Mounted under `/{slug}/api` after `instanceResolver`. An unknown `{slug}` returns 404 `Instance not found`, and a disabled one returns 403 with `adminDisabled: true`. The guest and admin apps use these responses to show their not-found pages.

### Guest-facing

The guest device comes only from the `fingerprint_id` cookie. Ids in the request body or query are ignored. OAuth sign-in adds the `spotiqueue_guest_id` identity cookie and the per-queue `spotiqueue_guest_session` cookie.

| Method | Path | Purpose |
|--------|------|---------|
| POST | `/fingerprint/generate` | Set the `fingerprint_id` cookie and return guest gate state |
| POST | `/fingerprint/validate` | Check the cookie device, cooldown and display name |
| POST | `/fingerprint/whitelist-request` | Ask the host for access to an invite-only queue. Body `{ message? }` |
| GET | `/config/public` | Public config, queue name (`instance_name`) and `theme { enabled, colors }`, which is off for the default `spotiqueue` theme. Cached for 2 seconds with an ETag |
| GET | `/queue/current` | Queue snapshot. SpotiQueue rows (`source: spotiqueue`) come before Spotify's own queue. `spotify.available` is false with a `state` and `message` when Spotify is not usable |
| POST | `/queue/search` | Spotify search. Needs the `fingerprint_id` cookie |
| POST | `/queue/add` | Add a track to the local queue. Returns `queue_item_id`, or 409 when the track is already queued |
| POST | `/queue/undo` | Remove one of your own recent pending songs and refund its cooldown charge |
| POST | `/queue/vote` | Up or down vote on a `queue_item_id` |
| GET | `/queue/votes` | Vote totals keyed by `queue_item_id` |
| GET | `/now-playing` | Now playing, `server_time` and optional lyrics |
| GET | `/album-art?url=` | Same-origin proxy for Spotify album art |
| GET | `/{google,github,discord}/login` | Start guest OAuth. Returns `{ authUrl }` |
| GET | `/{google,github,discord}/status` | Whether the provider is configured and linked |
| POST | `/{google,github,discord}/unlink` | Unlink the provider and end the guest session |
| POST | `/prequeue/submit` | Prequeue request |
| GET | `/songs` | Visible whitelist (`list=allow`) or blacklist (`list=deny`), with `q`, `page` and `limit` |
| POST | `/songs/search` | Search Spotify for a song request |
| POST | `/songs/requests` | Request a song for the whitelist with `track_id` or `track_url` |

### Instance admin (account session of the queue owner)

| Method | Path | Purpose |
|--------|------|---------|
| POST | `/admin/logout` | End the account session |
| GET | `/admin/session` | Admin session state |
| GET | `/admin/devices`, `/admin/devices/:id` | Devices with `status`, `sort` and `order`, and one device with its queue history |
| POST | `/admin/devices/:id/block`, `/admin/devices/:id/unblock` | Block or unblock a device |
| POST | `/admin/devices/:id/reset-cooldown`, `/admin/devices/reset-all-cooldowns` | Reset cooldowns |
| POST/DELETE | `/admin/devices/:id/allowlist` | Add or remove a device from the guest allowlist |
| GET | `/admin/pending-counts` | Pending prequeue, song request and access request counts |
| GET/POST/DELETE | `/admin/banned-tracks` | Legacy bans, stored on the blacklist |
| GET | `/admin/client-url` | Public queue URL |
| GET | `/admin/stats?range=24h\|7d\|30d` | Statistics, time series and breakdowns |
| POST | `/admin/reset-settings`, `/admin/reset-all-data` | Danger zone. Requires `{ confirmSlug }` |
| GET | `/admin/queue` | Live queue with guest labels |
| POST | `/admin/queue/reorder` | Reorder pending songs with `ordered_ids` |
| DELETE | `/admin/queue/items/:id` | Remove a pending song |
| POST | `/admin/queue/items/:id/ban-track`, `/block-device`, `/force-cooldown` | Moderate a pending song |
| POST | `/admin/queue/play`, `/pause`, `/seek`, `/skip` | Playback control |
| POST | `/admin/queue/clear`, `/admin/queue/clear-spotify` | Clear pending SpotiQueue songs or Spotify's own queue |
| GET/POST | `/admin/songs` | Whitelist (`allow`) or blacklist (`deny`). Add with `list` and `track_id` |
| DELETE | `/admin/songs/:list/:trackId` | Remove every entry for a song on that list |
| GET | `/admin/songs/check?track_id=` | Whether a song is whitelisted or banned |
| POST | `/admin/songs/search` | Search Spotify with list membership |
| GET | `/admin/songs/whitelist/enabled` | Whether the whitelist is enforced |
| GET/POST | `/admin/songs/playlists` | Playlist and album sources. Import with `list_type`, `playlist_id` and `auto_push` |
| PATCH/DELETE | `/admin/songs/playlists/:id` | Set `auto_push` or remove a source |
| POST | `/admin/songs/playlists/:id/sync` | Sync a source from Spotify |
| GET | `/admin/songs/playlists/:id/songs` | Songs from one source |
| DELETE | `/admin/songs/playlists/:id/songs/:trackId` | Remove a song from one source |
| GET | `/admin/songs/requests` | Guest song requests by `status` |
| POST | `/admin/songs/requests/:id/approve`, `/admin/songs/requests/:id/deny` | Resolve a song request |
| GET/POST | `/admin/guest-whitelist` | Guest allowlist. Add with `fingerprint_id`, `guest_identity_id` or `email` |
| DELETE | `/admin/guest-whitelist/:id` | Remove an allowlist entry |
| GET | `/admin/guest-whitelist/requests` | Access requests by `status` |
| POST | `/admin/guest-whitelist/requests/:id/approve`, `/admin/guest-whitelist/requests/:id/deny` | Resolve an access request |
| GET/PUT | `/config`, `/config/:key` | Instance configuration. `GET /config` includes `vote_bump_preview`. `require_{provider}_auth` takes `off`, `required` or `supplementary`. `active_theme` selects the queue theme. Unknown keys return 400 `unknown_config_key` |
| GET | `/auth/authorize`, `/auth/status` | Spotify connect through the account callback |
| GET | `/auth/callback` | Legacy alias of `/api/platform/account/spotify/callback` |
| PUT/DELETE | `/auth/credentials` | 410 `byok_account_scoped`. Credentials live in System settings |
| POST | `/auth/disconnect` | Disconnect Spotify |
| GET/POST | `/prequeue/pending`, `/prequeue/approve/:id`, `/prequeue/decline/:id` | Prequeue moderation |
| POST | `/prequeue/:id/ban-track`, `/block-device`, `/force-cooldown` | Moderate a prequeue request |

## Not available in OSS default build

| Area | Note |
|------|------|
| `/api/v1/{slug}/*` | Public API v1 (integrators) |
| Integrator guest-auth handoff | `/{slug}/guest-auth` |
| Billing webhooks | Removed |

The server returns **404** for `/api/v1`, `/docs/public-api` and `/{slug}/guest-auth`. Marketing and legal pages are not served, and paths such as `/gallery` or `/terms` are ordinary queue URLs (see [ACCESS_FLOWS.md](./ACCESS_FLOWS.md)).
