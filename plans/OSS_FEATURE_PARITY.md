# OSS feature parity

Bring every in-scope SaaS feature to parity in this OSS tree. Each stage is one pull request in a stack based on `saas-to-oss-migration`.

## Goals

- Port the SaaS server behavior and UI for every in-scope feature.
- Apply the owner's recorded decisions for OSS.
- Leave out excluded and future features.

## Locked design decisions

- One admin account owns every queue. Each queue can use its own Spotify account.
- One origin with path routing: `/account`, `/{slug}`, `/{slug}/admin`.
- No plan gating. Every feature is unlocked.
- Admin and System settings pages use `?p=` and their sections or subpages use `&s=`.
- Guest undo replaces the grace period and pending queue locks.
- Song lists are one whitelist and one blacklist on a single admin page with `whitelist`, `blacklist` and `requests` subpages.
- Guest identity uses `guest_identities` and `guest_sessions`. A second provider is added to the current guest identity.
- The admin can change a queue slug in the admin Identity section. The old URL returns 404.
- Each queue has one theme, defaulting to SpotiQueue. Any other saved theme applies to the guest page, songs page and bigscreen, including the bigscreen brand colour.
- Appearance syncs across devices for the admin only. Light and dark switch with a smooth transition.
- Host settings live only on the Host tab of System settings.
- The updater supports git checkouts run by systemd. Docker installs get a notice with the update command.
- The GitHub Pages demo covers the guest and admin pages without a password form.
- No product tours, no legacy admin password login, no OAuth link consent, no automatic OAuth linking by email.

## Data model and migrations

New migrations in `server/db/migrations/`:

- `005_local_queue.sql`: `queue_items`, `queue_depth_samples`, item-linked votes and attempts. Drops the grace period tables.
- `006_guest_identity.sql`: guest identity cookie token, verified email, Discord columns and guest OAuth modes.
- `007_guest_allowlist.sql`: `guest_whitelist` and `guest_whitelist_requests`. Moves existing `guest_allowlist` rows.
- `008_song_lists.sql`: `whitelisted_tracks`, extended `banned_tracks`, playlist sources and `guest_song_requests`.
- `009_queue_themes.sql`: moves `queue_theme_preset` to `theme_enabled` and `active_theme` and drops retired config keys.
- `010_account_security.sql`: `link` OAuth flow, reset code attempts and `email_sends`. Moves shared Spotify credentials onto the admin account.
- `011_release_notes.sql`: `users.last_seen_release_notes_version`.
- `012_enforce_earlier_bans.sql`: keeps the blacklist on for queues with bans from before 008.
- `013_queue_theme_selection.sql`: drops `theme_enabled` and sets `active_theme` to `spotiqueue` where the theme was off.

## Stages

### 1. Server foundations

- `server/utils/processLifecycle.js`: fatal handlers and graceful shutdown.
- `server/middleware/securityHeaders.js`, `server/middleware/requestLogger.js`.
- `server/utils/maintenance.js`, `server/static/maintenance.html`, `scripts/serve-maintenance.mjs`.
- `server/utils/statusReport.js`, `server/utils/integrationProbes.js`.
- `server/utils/spotifyAppRateLimit.js`, `server/middleware/platformSpotifyRateLimit.js`, `server/utils/spotifyProfile.js`.
- `server/routes/albumArt.js`.

### 2. Local queue engine

- `server/utils/localQueue.js`, `server/utils/voteBumpLimits.js`, `server/utils/voteCounts.js`, `server/utils/guestModeration.js`.
- `server/routes/queue.js`, `server/routes/prequeue.js`, `server/routes/nowPlaying.js`.
- `server/routes/admin-live-queue.js` serves `/{slug}/api/admin/queue/*`.
- The guest queue page and admin live queue move to the new queue payload in the same stage so the app keeps working.
- `server/tests/helpers/pgApp.js` runs integration tests against PostgreSQL when `TEST_DATABASE_URL` is set.

### 3. Guest identity, OAuth, allowlist and devices

- `server/utils/guest-sessions.js`, `server/utils/guest-auth.js`, `server/utils/guestFingerprint.js`, `server/utils/guestUsername.js`, `shared/guestAuthModes.cjs`.
- `server/routes/fingerprint.js`, `server/routes/guest-oauth.js`, `server/routes/discord-auth.js`, `server/utils/discordProfileRefresh.js`.
- Discord settings and redirect URI overrides in `server/utils/platformSettings.js` and `auth/src/pages/account/OAuthPanel.jsx`.
- `server/utils/guestWhitelist.js`, `server/utils/guestWhitelistRequests.js`, `server/routes/guest-allowlist.js` serving `/{slug}/api/admin/guest-whitelist/*`.
- Device routes and `GET /admin/pending-counts` in `server/routes/admin.js`.
- `admin/src/components/GuestAuthModeSelect.jsx`, `GuestAllowlist.jsx`, `DeviceManagement.jsx`.

### 4. Song lists

- `server/utils/songLists.js`, `server/utils/playlistSync.js`, `server/routes/songLists.js` (`/{slug}/api/songs`) and `server/routes/songListsAdmin.js` (`/{slug}/api/admin/songs`).
- Admin Song rules page in `admin/src/components/SongLists.jsx`, `SongListPanel.jsx`, `SongListTabSettings.jsx` and `SongRequests.jsx`, addressed with `?p=songs&s=whitelist|blacklist|requests`.
- `shared/urlSection.js` and `admin/src/lib/useUrlSection.js` keep `p` and `s` in the URL.
- Guest songs page in `client/src/components/SongListsPage.jsx`.
- Configuration keeps only `ban_explicit` in its Content section.

### 5. Configuration, identity, themes, QR code and danger zone

- `server/utils/configValidation.js` allowlists and validates keys for `server/routes/config.js`.
- `admin/src/components/Configuration.jsx` with `?p=config&s=` sections and the unsaved-changes guard in `admin/src/App.jsx`.
- Slug change through `PATCH /api/platform/instances/:slug` in `server/routes/platform-instances.js`.
- Queue themes in `server/utils/queueTheme.js`, `admin/src/components/Theming.jsx`, `admin/src/components/ui/color-picker.jsx` and `client/src/lib/queueTheme.js`.
- QR code in `admin/src/components/QrCode.jsx` and `admin/src/lib/queueQrExport.js`.
- Danger zone in `admin/src/components/DangerZone.jsx` with `POST /admin/reset-settings` and `POST /admin/reset-all-data`.

### 5b. Spotify connect and statistics

- Spotify connect in `server/routes/auth.js` and `server/utils/spotifyOwnerOAuth.js`.
- Statistics in `server/utils/instanceStats.js` and `admin/src/components/Stats.jsx` with `?p=stats&s=` sections.

### 6. Guest UI

- Bigscreen at `/{slug}/bigscreen` in `client/src/components/Display.jsx`, with layout and lyric helpers in `client/src/lib/displayLayout.js`.
- Lyrics from `server/routes/nowPlaying.js` and aura sampling in `client/src/hooks/useAuraColor.js` through `/{slug}/api/album-art`.
- Ink loading and error states for the bigscreen in `client/src/components/InstanceExistenceGate.jsx`.

### 7. Admin shell

- `admin/src/App.jsx` and `admin/src/lib/adminTabs.js` with `p` and `s` routing, the sign-in gate and pre-mounted panels.
- The instance admin Host settings tab and `/admin/host` are removed.
- Page routing in `server/createOssApp.js` serves every valid slug and any `/{slug}/*` guest path.
- Shared helpers `shared/externalLink.js` and `shared/formatDate.js`, favicons in each `public/` folder.

### 8. Account and System settings

- `auth/src/pages/AccountSettingsPage.jsx`, `auth/src/lib/settingsTabs.js`, `auth/src/lib/useSettingsSection.js` and `auth/src/lib/accountPrefetch.js` for `p` and `s` routing and kept-alive panels.
- Linked services in `auth/src/pages/account/LinkedServicesPanel.jsx`, `server/utils/userOAuthLinks.js` and `/api/platform/account/linked-services`.
- Signed TOTP challenge in `server/utils/pendingTotpToken.js` and `auth/src/lib/totpChallenge.js`.
- Re-authentication in `server/utils/reauth.js` and `auth/src/components/ReauthForm.jsx`.
- Password reset limits and HTML email in `server/utils/email.js`.
- Spotify credentials only on the admin account in `server/utils/spotifyAppCredentials.js`.
- Theme transition in `shared/applyAccountTheme.js`.

### 9. Updater, deployment and demo

- `server/utils/ossUpdate.js`, `server/utils/githubReleases.js`, `server/routes/oss-releases.js` and the hourly auto-update check.
- `auth/src/pages/UpdatesPage.jsx`, `auth/src/components/ReleaseNotes.jsx` and `auth/src/lib/updates.jsx`.
- `scripts/update-prod.sh`, `scripts/deploy/install-systemd.sh`, `scripts/backup-server.sh`, `scripts/restore-server.sh`, `scripts/build-production.mjs` and `scripts/run-migrations.mjs`.
- Multi-stage `Dockerfile` and a Compose file that reads `.env`.
- `scripts/smoke/` and `.github/workflows/smoke.yml`.
- `client/src/demo/` mocks for every guest and admin endpoint.
- `docs/ACCESS_FLOWS.md`, `docs/API.md`, `docs/OAUTH.md`, `DEPLOYMENT.md`, `oss-migration/UPDATING.md`.

### 10. Parity audit follow-up

- Fix every gap listed in the independent parity audit of the earlier stages.
- Spotify failures: keep the playing song through a failed read, report unreadable tokens as needing a reconnect, ignore failures of the Spotify queue read and clear cached state on reconnect.
- Migration 012 keeps earlier bans enforced, and provider-only allowlist entries show their account.
- Remove `dev:split`, `start:legacy` and the Vite proxies so every slug loads on the single dev port.
- Password reset retries after an SMTP failure and keeps one live reset code.
- The updater shows working manual commands, knows the Docker image's commit and reads the running version from releases.
- Remove the Enable queue theme switch so the saved theme always applies, and use the theme's brand colour on the bigscreen.
- Chart axis labels, System settings section routing, environment-backed secrets and the log level default.

## UI changes

- client: guest queue page, songs page and bigscreen.
- admin: shell and every panel.
- auth: System settings, security, OAuth links and updates.

## Docs to update

`docs/ACCESS_FLOWS.md`, `docs/API.md`, `docs/OAUTH.md`, `DEPLOYMENT.md`, `env.example`.

## Checkpoints

- [x] 1. Server foundations. `npm run test:unit`, `/api/health`, `/api/status`, maintenance page.
- [x] 2. Local queue engine. Add, undo, vote, bump and handoff.
- [x] 3. Guest identity, OAuth, allowlist and devices. Fingerprint generate, each provider gate, access requests and device actions.
- [x] 4. Song lists. Whitelist, blacklist, playlist sources and requests.
- [x] 5. Configuration, identity, themes, QR code and danger zone. Config validation, slug change, theme save and confirmed resets.
- [x] 5b. Spotify connect and statistics. Connect flow and each statistics range.
- [x] 6. Guest UI in a browser on desktop and mobile, light and dark. Bigscreen layout, lyrics, aura and guest page states.
- [x] 7. Admin shell with `p` and `s` routing in a browser on desktop and mobile, light and dark.
- [x] 8. Account UI in a browser on desktop and mobile, light and dark.
- [x] 9. Updater, deployment and demo. Production build, smoke tests and demo build.
- [x] 10. Parity audit follow-up. Every audited gap fixed and covered by a test.
