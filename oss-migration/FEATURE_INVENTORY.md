# SpotiQueue SaaS to OSS feature inventory

Source audit: SpotiQueue Prod (private SaaS codebase) via `docs/ACCESS_FLOWS.md`, `docs/API.md`, `PRODUCT.md`, and this workspace OSS tree (`client/`, `admin/`, `server/`).

Legend: **Complexity** is migration effort into the public OSS repo (Low / Medium / High / Very high), not calendar time.

## Move to OSS (DO)

### Donation banner (guest queue)
- **Category:** New for OSS
- **Description:** Persistent on-brand banner on guest queue linking to sponsor/donate URL; configurable dismiss per session.
- **Key paths / routes:** client guest shell
- **Apps:** client
- **Migration complexity:** Low
- **Notes:** OSS product goal: visible support CTAs without spam patterns.

### Donation footer (bigscreen + guest)
- **Category:** New for OSS
- **Description:** Footer row on /display and guest queue with short donate copy + external link.
- **Key paths / routes:** client/src/components/Display.jsx, App.jsx
- **Apps:** client
- **Migration complexity:** Low
- **Notes:** Owner-requested prominent donation surfacing.

### Donation nudge in instance admin
- **Category:** New for OSS
- **Description:** Settings panel section: link to support project; optional reminder after config save.
- **Key paths / routes:** admin Configuration
- **Apps:** admin
- **Migration complexity:** Low
- **Notes:** Non-modal nudge in admin Configuration or dedicated About.

### Donation link in README/onboarding
- **Category:** New for OSS
- **Description:** Self-host setup docs point to donation once; not billing.
- **Key paths / routes:** README.md, QUICKSTART.md
- **Apps:** docs
- **Migration complexity:** Low
- **Notes:** Documentation only.

### Guest queue page
- **Category:** Guest queue
- **Description:** Search, URL paste, request tracks, now playing, up-next list, owner/admin link when session matches.
- **Key paths / routes:** client/{slug} or /, client/src/App.jsx
- **Apps:** client, server
- **Migration complexity:** Medium (slug routing + Postgres)
- **Notes:** Core product; partial in OSS at /.

### Bigscreen / TV display
- **Category:** Guest queue
- **Description:** Full-screen now playing, lyrics, aura, up-next, QR, layout resize; public without guest OAuth.
- **Key paths / routes:** client/src/components/Display.jsx
- **Apps:** client, server
- **Migration complexity:** Low–Medium
- **Notes:** OSS has /display; SaaS uses /{slug}/bigscreen with theming.

### Song lists guest page
- **Category:** Guest queue
- **Description:** Whitelist/blacklist browse, search, request-a-song when enabled.
- **Key paths / routes:** /{slug}/songs, server guest song list routes
- **Apps:** client, server
- **Migration complexity:** High
- **Notes:** Not in current OSS workspace.

### Queue grace period + undo
- **Category:** Guest queue
- **Description:** Confirm/cancel pending add; undo last N queued songs.
- **Key paths / routes:** server/routes/queue.js, config
- **Apps:** server, admin
- **Migration complexity:** Medium
- **Notes:** Production config keys; verify OSS queue.js parity.

### Vote bump (Pro in SaaS)
- **Category:** Guest queue
- **Description:** Configurable vote thresholds moving tracks up queue.
- **Key paths / routes:** admin Live queue, server/routes/queue.js
- **Apps:** admin, server
- **Migration complexity:** Medium
- **Notes:** Include unlocked in OSS (no plan gate).

### Downvoting toggle
- **Category:** Guest queue
- **Description:** Separate config for downvotes vs up-only.
- **Key paths / routes:** instance config, Queue.jsx
- **Apps:** client, admin
- **Migration complexity:** Low
- **Notes:** OSS may have partial voting_enabled only.

### Song whitelist search filter
- **Category:** Guest queue
- **Description:** When allowlist on, search only returns allowlisted tracks.
- **Key paths / routes:** server/routes/queue.js
- **Apps:** server
- **Migration complexity:** Medium
- **Notes:** SaaS guest_whitelist + song lists.

### Rate-limit redirect to admin
- **Category:** Guest queue
- **Description:** 429 shows link to admin when config enabled.
- **Key paths / routes:** instance config, client App
- **Apps:** client
- **Migration complexity:** Low
- **Notes:** Small UX feature.

### Custom rate-limit message
- **Category:** Guest queue
- **Description:** Pro-gated message text on cooldown in SaaS.
- **Key paths / routes:** rate_limit_custom_message_* config
- **Apps:** admin, client
- **Migration complexity:** Low
- **Notes:** Ship enabled in OSS.

### Queue time estimates
- **Category:** Guest queue
- **Description:** Guest/bigscreen ETA copy for queue length and per-song.
- **Key paths / routes:** guest_show_* bigscreen_show_* config
- **Apps:** client
- **Migration complexity:** Medium
- **Notes:** Pro-gated in SaaS; enable in OSS.

### Demo mode (/demo)
- **Category:** Guest queue
- **Description:** Client-mocked queue without backend.
- **Key paths / routes:** client/src/demo/
- **Apps:** client
- **Migration complexity:** Low
- **Notes:** Useful for GH pages demo; optional in self-host.

### Device fingerprinting
- **Category:** Guest auth
- **Description:** Cookie-based FP, cooldowns, blocks.
- **Key paths / routes:** server/routes/fingerprint.js
- **Apps:** server
- **Migration complexity:** Low
- **Notes:** In OSS today.

### Require username
- **Category:** Guest auth
- **Description:** Display name gate before queueing.
- **Key paths / routes:** fingerprint generate, App.jsx
- **Apps:** client, server
- **Migration complexity:** Low
- **Notes:** In OSS.

### Google guest OAuth
- **Category:** Guest auth
- **Description:** Optional gate; apex callback middleware.
- **Key paths / routes:** server/routes/google-auth.js, guest OAuth flows
- **Apps:** server
- **Migration complexity:** Medium
- **Notes:** OSS has google-auth; SaaS uses guest_oauth_states.

### GitHub guest OAuth
- **Category:** Guest auth
- **Description:** Pro-required option in SaaS.
- **Key paths / routes:** server guest github, lib/guestAuthModes
- **Apps:** server, client
- **Migration complexity:** Medium
- **Notes:** Include in OSS without plan gate.

### Discord guest OAuth
- **Category:** Guest auth
- **Description:** Pro-required option in SaaS.
- **Key paths / routes:** server guest discord
- **Apps:** server, client
- **Migration complexity:** Medium
- **Notes:** Include in OSS without plan gate.

### OAuth link consent
- **Category:** Guest auth
- **Description:** /oauth/link-consent after guest OAuth while signed in.
- **Key paths / routes:** auth /oauth/link-consent
- **Apps:** auth, client
- **Migration complexity:** Medium
- **Notes:** Only if platform accounts exist in OSS fork.

### Admin shell + tab navigation
- **Category:** Instance admin
- **Description:** Owner UI at /{slug}/admin with ?p= tabs.
- **Key paths / routes:** admin/src/AdminRoot.jsx
- **Apps:** admin
- **Migration complexity:** High (auth model)
- **Notes:** OSS uses separate port + password; SaaS uses platform session.

### Spotify connect tab
- **Category:** Instance admin
- **Description:** Per-instance Spotify user OAuth; BYOK at account level in SaaS.
- **Key paths / routes:** admin SpotifyConnect, server/routes/auth.js
- **Apps:** admin, server
- **Migration complexity:** Medium
- **Notes:** OSS: admin SpotifyConnect + env tokens.

### Live queue management
- **Category:** Instance admin
- **Description:** Now playing control, skip, clear queues, reorder, ban/block from queue.
- **Key paths / routes:** admin LiveQueue.jsx
- **Apps:** admin, server
- **Migration complexity:** High
- **Notes:** Not in OSS workspace.

### QR code + share URL
- **Category:** Instance admin
- **Description:** Custom queue URL override, QR PNG, share image.
- **Key paths / routes:** admin QrCode
- **Apps:** admin
- **Migration complexity:** Low
- **Notes:** OSS has QrCode component.

### Prequeue moderation
- **Category:** Instance admin
- **Description:** Approve/decline pending requests.
- **Key paths / routes:** PrequeueManagement
- **Apps:** admin, server
- **Migration complexity:** Low
- **Notes:** In OSS.

### Device management
- **Category:** Instance admin
- **Description:** List, block, reset cooldown, history.
- **Key paths / routes:** DeviceManagement
- **Apps:** admin, server
- **Migration complexity:** Low
- **Notes:** In OSS.

### Guest allowlist (invite-only)
- **Category:** Instance admin
- **Description:** Pro feature: approved devices/emails/OAuth ids.
- **Key paths / routes:** admin GuestAllowlist
- **Apps:** admin, server
- **Migration complexity:** High
- **Notes:** Unlock in OSS.

### Banned tracks
- **Category:** Instance admin
- **Description:** Manual ban list by Spotify ID.
- **Key paths / routes:** BannedTracks
- **Apps:** admin, server
- **Migration complexity:** Low
- **Notes:** In OSS BannedTracks.

### Song lists (whitelist/blacklist/requests)
- **Category:** Instance admin
- **Description:** Playlist import, auto_push, guest requests.
- **Key paths / routes:** admin SongLists, song_playlists tables
- **Apps:** admin, server
- **Migration complexity:** High
- **Notes:** Major SaaS surface; absent OSS.

### Queue theming
- **Category:** Instance admin
- **Description:** Built-in SpotiQueue themes + custom palettes light/dark.
- **Key paths / routes:** admin ?p=theme, lib/queueTheme
- **Apps:** admin, client
- **Migration complexity:** High
- **Notes:** Pro-gated in SaaS; core brand experience.

### Configuration panel
- **Category:** Instance admin
- **Description:** All instance toggles: queue, voting, aura, limits, guest auth modes, song lists visibility.
- **Key paths / routes:** Configuration.jsx, server/config
- **Apps:** admin, server
- **Migration complexity:** Medium
- **Notes:** OSS Configuration.jsx subset.

### Identity + vanity URL
- **Category:** Instance admin
- **Description:** Display name and Pro vanity alias via dashboard API.
- **Key paths / routes:** PATCH /api/platform/instances
- **Apps:** auth, admin
- **Migration complexity:** Medium
- **Notes:** OSS: single instance; vanity optional.

### Statistics dashboard
- **Category:** Instance admin
- **Description:** Basic + advanced analytics charts.
- **Key paths / routes:** Stats.jsx, /api/admin/stats
- **Apps:** admin
- **Migration complexity:** Medium
- **Notes:** OSS has Stats; SaaS splits Free/Pro depth.

### Danger zone / delete queue
- **Category:** Instance admin
- **Description:** Reset data, delete instance.
- **Key paths / routes:** admin danger, platform instances API
- **Apps:** admin, server
- **Migration complexity:** Medium
- **Notes:** OSS reset-all-data; delete instance is SaaS multi-tenant.

### Admin product tour
- **Category:** Instance admin
- **Description:** Locked walkthrough on first admin open.
- **Key paths / routes:** lib/productTour, admin
- **Apps:** admin
- **Migration complexity:** Medium
- **Notes:** SaaS tours; valuable for OSS onboarding.

### Legacy admin password login
- **Category:** Instance admin
- **Description:** Local password + TOTP session (OSS style).
- **Key paths / routes:** server admin login (OSS)
- **Apps:** admin, server
- **Migration complexity:** Low
- **Notes:** May remain for single-tenant; SaaS uses platform session.

### Email login + remember me
- **Category:** Host account
- **Description:** Password login with rate limits.
- **Key paths / routes:** auth /login
- **Apps:** auth
- **Migration complexity:** Medium
- **Notes:** Optional if dash SPA omitted.

### Google platform login/signup
- **Category:** Host account
- **Description:** OAuth for host accounts.
- **Key paths / routes:** platform google OAuth
- **Apps:** auth, server
- **Migration complexity:** Medium
- **Notes:** Optional for self-host.

### GitHub platform login/signup
- **Category:** Host account
- **Description:** OAuth via apex guest callback multiplex.
- **Key paths / routes:** platform github OAuth
- **Apps:** auth, server
- **Migration complexity:** Medium
- **Notes:** Optional for self-host.

### TOTP 2FA (account)
- **Category:** Host account
- **Description:** Authenticator enroll, backup codes.
- **Key paths / routes:** auth security panel
- **Apps:** auth, server
- **Migration complexity:** Medium
- **Notes:** Good for exposed dash hosts.

### WebAuthn security keys
- **Category:** Host account
- **Description:** Passkey login after TOTP.
- **Key paths / routes:** auth webauthn routes
- **Apps:** auth, server
- **Migration complexity:** Medium
- **Notes:** Optional hardening.

### Password reset / change
- **Category:** Host account
- **Description:** Forgot flow + in-account change.
- **Key paths / routes:** auth forgot/reset
- **Apps:** auth, server
- **Migration complexity:** Medium
- **Notes:** With email SMTP configured.

### Dashboard (multi-queue)
- **Category:** Host account
- **Description:** List/create/rename/delete instances.
- **Key paths / routes:** auth /dashboard
- **Apps:** auth
- **Migration complexity:** High
- **Notes:** OSS typically one queue; could simplify.

### Create queue wizard
- **Category:** Host account
- **Description:** /queues/new with BYOK check and Spotify authorize.
- **Key paths / routes:** auth queues/new
- **Apps:** auth
- **Migration complexity:** Medium
- **Notes:** Merge into first-run for single-tenant.

### Account Spotify BYOK
- **Category:** Host account
- **Description:** Save encrypted Client ID/Secret per account.
- **Key paths / routes:** account spotify credentials
- **Apps:** auth, server
- **Migration complexity:** Medium
- **Notes:** SaaS model; OSS uses .env today.

### Session management
- **Category:** Host account
- **Description:** List/revoke sessions.
- **Key paths / routes:** account sessions
- **Apps:** auth, server
- **Migration complexity:** Low
- **Notes:** If dash auth retained.

### Account product tour
- **Category:** Host account
- **Description:** Dashboard walkthrough.
- **Key paths / routes:** account tour status
- **Apps:** auth
- **Migration complexity:** Medium
- **Notes:** If dash SPA ships in OSS.

### Release notes (account)
- **Category:** Host account
- **Description:** Read notes; Pro webhook notify.
- **Key paths / routes:** auth /release-notes
- **Apps:** auth, server
- **Migration complexity:** Low
- **Notes:** Webhook SaaS-specific; reading notes optional.

### Search, add to queue, now playing
- **Category:** Spotify integration
- **Description:** Spotify Web API with refresh tokens.
- **Key paths / routes:** server/utils/spotify.js, routes/queue.js
- **Apps:** server
- **Migration complexity:** Low
- **Notes:** Core; in OSS.

### Synced lyrics (LRCLIB)
- **Category:** Spotify integration
- **Description:** Now playing and bigscreen lyrics.
- **Key paths / routes:** server/utils/lyrics.js
- **Apps:** server
- **Migration complexity:** Low
- **Notes:** In OSS.

### Album art proxy
- **Category:** Spotify integration
- **Description:** Allowlisted CDN proxy for album-art.
- **Key paths / routes:** GET /{slug}/api/album-art
- **Apps:** server
- **Migration complexity:** Low
- **Notes:** SaaS security hardening.

### Pending queue locks / expiry
- **Category:** Spotify integration
- **Description:** 1s timer processing grace-period adds.
- **Key paths / routes:** server/routes/queue.js
- **Apps:** server
- **Migration complexity:** Low
- **Notes:** In OSS queue.js.

### Max song duration filter
- **Category:** Spotify integration
- **Description:** Reject overly long tracks.
- **Key paths / routes:** instance config
- **Apps:** server, admin
- **Migration complexity:** Low
- **Notes:** Instance config.

### Explicit content filter
- **Category:** Spotify integration
- **Description:** ban_explicit config.
- **Key paths / routes:** config
- **Apps:** admin
- **Migration complexity:** Low
- **Notes:** In OSS.

### SMTP / OAuth platform settings UI
- **Category:** Platform admin
- **Description:** Configure platform email and OAuth apps.
- **Key paths / routes:** settings/email, settings/oauth
- **Apps:** platform-admin
- **Migration complexity:** Medium
- **Notes:** Self-host uses env files instead.

### GET /api/status dependency probes
- **Category:** Infrastructure
- **Description:** Uptime monitor endpoint with billing/email probes.
- **Key paths / routes:** server status route
- **Apps:** server
- **Migration complexity:** Low
- **Notes:** Useful for self-host monitoring; strip billing.

### Maintenance mode
- **Category:** Infrastructure
- **Description:** Global maintenance flag.
- **Key paths / routes:** maintenance.js
- **Apps:** server
- **Migration complexity:** Low
- **Notes:** Optional env for self-host.

### Env variables admin UI
- **Category:** Infrastructure
- **Description:** Edit .env from admin (OSS has EnvVariables).
- **Key paths / routes:** admin EnvVariables
- **Apps:** admin
- **Migration complexity:** Low
- **Notes:** Present in OSS admin.

### Docker / compose / deploy docs
- **Category:** Infrastructure
- **Description:** Container and PM2 deployment.
- **Key paths / routes:** Dockerfile, DEPLOYMENT.md
- **Apps:** docs
- **Migration complexity:** Low
- **Notes:** In OSS repo.

### Cloudflare tunnel guide
- **Category:** Infrastructure
- **Description:** Expose without port forward.
- **Key paths / routes:** CLOUDFLARE_TUNNEL.md
- **Apps:** docs
- **Migration complexity:** Low
- **Notes:** OSS doc CLOUDFLARE_TUNNEL.md.

### SpotiQueue default theme + built-ins
- **Category:** Theming & UX
- **Description:** Sunset, Ocean, Berry palettes.
- **Key paths / routes:** lib/queueTheme, admin theme tab
- **Apps:** admin, client
- **Migration complexity:** Medium
- **Notes:** Brand experience for self-hosters.

### Account-synced light/dark/compact
- **Category:** Theming & UX
- **Description:** Theme stored on user row, shared across dash/admin/guest.
- **Key paths / routes:** PUT /api/platform/theme, compact-mode
- **Apps:** auth, client
- **Migration complexity:** Medium
- **Notes:** OSS: local theme toggle only today.

### Immersive aura mode
- **Category:** Theming & UX
- **Description:** Album-color bigscreen/guest accents.
- **Key paths / routes:** aura_enabled, useAuraColor
- **Apps:** client
- **Migration complexity:** Low
- **Notes:** Pro-gated in SaaS.

### Lyrics delay offset
- **Category:** Theming & UX
- **Description:** Configurable sync nudge.
- **Key paths / routes:** config, Display
- **Apps:** client
- **Migration complexity:** Low
- **Notes:** Instance config lyrics_delay_seconds.

### OAUTH redirect matrix doc
- **Category:** Documentation
- **Description:** BYO callback URLs.
- **Key paths / routes:** docs/OAUTH.md
- **Apps:** docs
- **Migration complexity:** Low
- **Notes:** Self-hosters need exact URIs.

## SaaS-only (DON'T)

### Guest footer legal + contact
- **Category:** Guest queue
- **Description:** Terms/privacy links and mailto contact on queue.
- **Key paths / routes:** client footer
- **Apps:** client
- **Migration complexity:** Low
- **Notes:** Self-hosters need policies; contact may be env-specific.

### Mobile ad slots (free tier)
- **Category:** Guest queue
- **Description:** AdSlot on guest queue for non-Pro owners when ads_enabled.
- **Key paths / routes:** client AdSlot
- **Apps:** client
- **Migration complexity:** N/A
- **Notes:** SaaS monetization; not for self-host OSS.

### Hosted guest-auth handoff page
- **Category:** Guest auth
- **Description:** Public API integrator guest sign-in at /{slug}/guest-auth.
- **Key paths / routes:** client GuestAuthHandoffPage, guest-auth routes
- **Apps:** client, server
- **Migration complexity:** High
- **Notes:** Only if Public API ships in OSS.

### Email signup + verification
- **Category:** Host account
- **Description:** Create account, verify email before dashboard.
- **Key paths / routes:** auth /signup, platform-auth
- **Apps:** auth, server
- **Migration complexity:** High
- **Notes:** OSS may use single admin password instead.

### Account hub overview
- **Category:** Host account
- **Description:** Plan info, DSAR download link, tour retake.
- **Key paths / routes:** auth /account?p=overview
- **Apps:** auth
- **Migration complexity:** Medium
- **Notes:** Strip billing/plan; keep export optional.

### Account deletion
- **Category:** Host account
- **Description:** Email-confirmed delete with TOTP.
- **Key paths / routes:** account delete
- **Apps:** auth, server
- **Migration complexity:** Low
- **Notes:** Less critical for self-host single user.

### Feedback form
- **Category:** Host account
- **Description:** POST /api/feedback to operator.
- **Key paths / routes:** auth dashboard footer
- **Apps:** auth, server
- **Migration complexity:** N/A
- **Notes:** Sends to SpotiQueue ops; self-hosters use own channels.

### Signup/signup waitlist gates
- **Category:** Host account
- **Description:** Invite-only beta, closed signups.
- **Key paths / routes:** signupGate.js, signup-waitlist
- **Apps:** server
- **Migration complexity:** N/A
- **Notes:** Platform operator control.

### Stripe checkout + portal
- **Category:** Billing & plans
- **Description:** Pro subscription purchase and management.
- **Key paths / routes:** /api/platform/billing/*, webhooks
- **Apps:** auth, server
- **Migration complexity:** N/A
- **Notes:** SaaS revenue.

### Lemon Squeezy webhook (legacy)
- **Category:** Billing & plans
- **Description:** Residual LS subscription handling.
- **Key paths / routes:** server/utils/lemonSqueezy.js
- **Apps:** server
- **Migration complexity:** N/A
- **Notes:** SaaS migration path only.

### Free vs Pro entitlements engine
- **Category:** Billing & plans
- **Description:** Paywall, grandfathering, feature masks.
- **Key paths / routes:** server/utils/userPlan.js
- **Apps:** server
- **Migration complexity:** N/A
- **Notes:** Replace with all features on or OSS feature flags.

### Founding supporter month
- **Category:** Billing & plans
- **Description:** Trial grant, modals, discount coupons.
- **Key paths / routes:** foundingTrial.js
- **Apps:** auth, server
- **Migration complexity:** N/A
- **Notes:** SaaS growth mechanic.

### Pro/Business waitlist
- **Category:** Billing & plans
- **Description:** Marketing waitlist forms.
- **Key paths / routes:** POST /api/platform/waitlist
- **Apps:** client, server
- **Migration complexity:** N/A
- **Notes:** SaaS.

### Pricing + plan compare pages
- **Category:** Billing & plans
- **Description:** /pricing, /pricing/compare marketing.
- **Key paths / routes:** client marketing routes
- **Apps:** client
- **Migration complexity:** N/A
- **Notes:** SaaS marketing.

### Over-cap queue lockout
- **Category:** Billing & plans
- **Description:** Extra queues frozen when plan lapses.
- **Key paths / routes:** plan_queue_limit
- **Apps:** server, admin
- **Migration complexity:** N/A
- **Notes:** Multi-tenant billing enforcement.

### Priority support threads
- **Category:** Billing & plans
- **Description:** Account billing tab support chat.
- **Key paths / routes:** pro-support routes
- **Apps:** auth, server
- **Migration complexity:** N/A
- **Notes:** Operator-to-customer SaaS support.

### REST v1 guest-equivalent API
- **Category:** Public API
- **Description:** Bearer API keys, /api/v1/{slug}/*.
- **Key paths / routes:** server/routes/public-api-v1.js
- **Apps:** server
- **Migration complexity:** High
- **Notes:** Product feature for integrators; heavy scope.

### API key management UI
- **Category:** Public API
- **Description:** Developer tab: keys, permissions matrix.
- **Key paths / routes:** auth developer-api panel
- **Apps:** auth
- **Migration complexity:** High
- **Notes:** Depends on Public API in OSS.

### Hosted guest-auth for integrators
- **Category:** Public API
- **Description:** start/exchange handoff codes.
- **Key paths / routes:** guest-auth public-api routes
- **Apps:** server, client
- **Migration complexity:** High
- **Notes:** Coupled to Public API.

### Integrator docs site
- **Category:** Public API
- **Description:** /docs/public-api/v1 static reference.
- **Key paths / routes:** client PublicApiDocsPage, docs/public-api
- **Apps:** client, docs
- **Migration complexity:** Medium
- **Notes:** Ship if API ships.

### Shared platform Spotify credentials
- **Category:** Spotify integration
- **Description:** Operator-provided fallback creds + rate limits.
- **Key paths / routes:** platform settings spotify
- **Apps:** server
- **Migration complexity:** N/A
- **Notes:** SaaS operator convenience.

### Terms of Service page
- **Category:** Legal & policies
- **Description:** Host-facing legal at /terms.
- **Key paths / routes:** legal-files-policies, client /terms
- **Apps:** client
- **Migration complexity:** Low (copy edit)
- **Notes:** Adapt for self-host; source in legal-files-policies.

### Privacy policy page
- **Category:** Legal & policies
- **Description:** /privacy.
- **Key paths / routes:** legal-files-policies
- **Apps:** client
- **Migration complexity:** Low
- **Notes:** Self-hosters must publish.

### Data retention policy
- **Category:** Legal & policies
- **Description:** /data-retention.
- **Key paths / routes:** legal-files-policies
- **Apps:** client
- **Migration complexity:** Low
- **Notes:** Self-host disclosure.

### Hosting provider policy
- **Category:** Legal & policies
- **Description:** /hosting-policy for self-hosters.
- **Key paths / routes:** legal-files-policies
- **Apps:** client
- **Migration complexity:** Low
- **Notes:** Explains host responsibilities.

### Policy change blast email
- **Category:** Legal & policies
- **Description:** Platform-admin batch notify all users.
- **Key paths / routes:** platform-admin policy-notify
- **Apps:** platform-admin
- **Migration complexity:** N/A
- **Notes:** SaaS operator broadcast.

### Landing + core marketing SPA
- **Category:** Marketing site
- **Description:** Routes: /, /what-is, /use-cases, /gallery, /compare.
- **Key paths / routes:** client/src/marketing/
- **Apps:** client
- **Migration complexity:** N/A
- **Notes:** Promotes spotiqueue.com SaaS.

### Long-form SEO articles
- **Category:** Marketing site
- **Description:** Static HTML guides under /how-it-works, /faq, etc.
- **Key paths / routes:** marketing-pages/
- **Apps:** client
- **Migration complexity:** N/A
- **Notes:** SaaS acquisition; OSS uses README/docs.

### Gallery from CDN index
- **Category:** Marketing site
- **Description:** Screenshot gallery for marketing.
- **Key paths / routes:** client/public/gallery/
- **Apps:** client
- **Migration complexity:** Low
- **Notes:** Could become docs only.

### Landing queue count stat
- **Category:** Marketing site
- **Description:** Hydrated public-config queue count.
- **Key paths / routes:** landingQueueStats.js
- **Apps:** server
- **Migration complexity:** N/A
- **Notes:** SaaS social proof.

### Service shutdown notice
- **Category:** Marketing site
- **Description:** Global banner when service winding down.
- **Key paths / routes:** serviceShutdown
- **Apps:** server, client
- **Migration complexity:** N/A
- **Notes:** SaaS operator.

### Platform-admin SPA
- **Category:** Platform admin
- **Description:** Superadmin on admin.* host.
- **Key paths / routes:** platform-admin/
- **Apps:** platform-admin
- **Migration complexity:** N/A
- **Notes:** Multi-tenant ops.

### Users directory + grants
- **Category:** Platform admin
- **Description:** Ban, Pro grant, founding month, delete.
- **Key paths / routes:** platform-admin /users
- **Apps:** platform-admin, server
- **Migration complexity:** N/A
- **Notes:** Operator only.

### Instances directory
- **Category:** Platform admin
- **Description:** Cross-tenant instance edit.
- **Key paths / routes:** platform-admin /instances
- **Apps:** platform-admin
- **Migration complexity:** N/A
- **Notes:** Operator only.

### Feedback inbox
- **Category:** Platform admin
- **Description:** Dashboard feedback triage.
- **Key paths / routes:** platform-admin /feedback
- **Apps:** platform-admin
- **Migration complexity:** N/A
- **Notes:** Operator only.

### Pro support inbox
- **Category:** Platform admin
- **Description:** Reply to paying customers.
- **Key paths / routes:** platform-admin /pro-support
- **Apps:** platform-admin
- **Migration complexity:** N/A
- **Notes:** Operator only.

### Release notes publisher
- **Category:** Platform admin
- **Description:** Publish account release notes + webhooks.
- **Key paths / routes:** platform-admin /release-notes
- **Apps:** platform-admin
- **Migration complexity:** N/A
- **Notes:** SaaS comms; OSS uses CHANGELOG.

### Product settings
- **Category:** Platform admin
- **Description:** pricing_enabled, paywall, ads, founding trial.
- **Key paths / routes:** settings/product
- **Apps:** platform-admin
- **Migration complexity:** N/A
- **Notes:** SaaS product ops.

### Signup allowlist + invites
- **Category:** Platform admin
- **Description:** Beta access control.
- **Key paths / routes:** settings/access
- **Apps:** platform-admin
- **Migration complexity:** N/A
- **Notes:** SaaS gating.

### Device-trusted admin login
- **Category:** Platform admin
- **Description:** Email code for new platform-admin devices.
- **Key paths / routes:** platform-admin login chain
- **Apps:** platform-admin
- **Migration complexity:** N/A
- **Notes:** Operator security model.

### Vanity alias redirects
- **Category:** Infrastructure
- **Description:** 302 from pretty slug to permanent slug.
- **Key paths / routes:** instance_aliases
- **Apps:** server
- **Migration complexity:** Medium
- **Notes:** Nice-to-have self-host.

### Transactional email (SMTP)
- **Category:** Infrastructure
- **Description:** Verify, reset, delete emails.
- **Key paths / routes:** server/utils/email.js
- **Apps:** server
- **Migration complexity:** Medium
- **Notes:** Only if dash accounts enabled.

### Custom domains per queue
- **Category:** Future (SaaS plans)
- **Description:** Paid custom domain routing.
- **Key paths / routes:** future features/custom-domains.md
- **Apps:** n/a
- **Migration complexity:** N/A
- **Notes:** SaaS hosted feature.

### Business tier + Soundtrack.io
- **Category:** Future (SaaS plans)
- **Description:** Venue licensing integration.
- **Key paths / routes:** future features/business-tier-soundtrack.md
- **Apps:** n/a
- **Migration complexity:** N/A
- **Notes:** SaaS product line.

### Advertising architecture
- **Category:** Future (SaaS plans)
- **Description:** Free-tier ad slots beyond guest footer.
- **Key paths / routes:** future features/advertising-free-tier.md
- **Apps:** client
- **Migration complexity:** N/A
- **Notes:** SaaS monetization.

### ARCHITECTURE.md multi-app layout
- **Category:** Documentation
- **Description:** Four SPAs + server.
- **Key paths / routes:** docs/ARCHITECTURE.md
- **Apps:** docs
- **Migration complexity:** Low
- **Notes:** OSS may document two SPAs only.

## Gray / configurable (MAYBE)

### Platform session autofill
- **Category:** Guest auth
- **Description:** Logged-in host OAuth links pre-fill guest identity.
- **Key paths / routes:** guest bridge in ACCESS_FLOWS §8
- **Apps:** auth, client
- **Migration complexity:** Medium
- **Notes:** Single-user OSS may skip; multi-user dash may keep.

### Linked services
- **Category:** Host account
- **Description:** Link Google/GitHub/Discord for guest autofill.
- **Key paths / routes:** account linked-services
- **Apps:** auth
- **Migration complexity:** Medium
- **Notes:** If platform accounts kept.

### Account-level encrypted BYOK
- **Category:** Spotify integration
- **Description:** Encrypt Spotify app secrets at rest.
- **Key paths / routes:** server/utils/encryption.js
- **Apps:** server
- **Migration complexity:** Medium
- **Notes:** OSS uses .env; Postgres encryption for multi-user.

### Multi-tenant Postgres + migrations
- **Category:** Infrastructure
- **Description:** users, instances, instance_config, etc.
- **Key paths / routes:** server/db/migrations/
- **Apps:** server
- **Migration complexity:** Very high
- **Notes:** OSS today: SQLite single-tenant; migration is major.

### Host-based routing (apex/dash/admin)
- **Category:** Infrastructure
- **Description:** Hardened runtime host types.
- **Key paths / routes:** server/utils/domains.js
- **Apps:** server
- **Migration complexity:** High
- **Notes:** OSS: simple ports or single host.

### Instance slug resolver
- **Category:** Infrastructure
- **Description:** /:{slug}/api middleware.
- **Key paths / routes:** instanceResolver
- **Apps:** server
- **Migration complexity:** High
- **Notes:** OSS can use fixed path or single slug.

### Full karaoke mode
- **Category:** Future (SaaS plans)
- **Description:** Documented future Pro feature.
- **Key paths / routes:** future features/full-karaoke-mode.md
- **Apps:** n/a
- **Migration complexity:** TBD
- **Notes:** Not production-complete per future features README.

### Per-queue custom CSS
- **Category:** Future (SaaS plans)
- **Description:** Pro theming extension.
- **Key paths / routes:** future features/per-queue-custom-css.md
- **Apps:** admin
- **Migration complexity:** TBD
- **Notes:** Could merge with theme system.

### ACCESS_FLOWS + API reference
- **Category:** Documentation
- **Description:** Internal route maps for SaaS.
- **Key paths / routes:** docs/ACCESS_FLOWS.md, docs/API.md
- **Apps:** docs
- **Migration complexity:** Medium (rewrite)
- **Notes:** Adapt for OSS topology; valuable for contributors.

### WebSockets for live guest/admin UI
- **Category:** OSS enhancements (owner ideas)
- **Description:** Push queue, votes, and now-playing snapshots instead of client HTTP polling.
- **Key paths / routes:** client/src/lib/pollIntervals.js, GuestQueueContext.jsx, server/index.js
- **Apps:** client, admin, server
- **Migration complexity:** High
- **Notes:** Worth it long term but a separate chunk from SaaS parity: WS hub on Node, per-room subscribe, reconnect, and fallback polling. Server still needs Spotify reads on a timer (no Spotify push for queue state). Touches guest, display, admin live views.

### Multiple queue instances on one self-host
- **Category:** OSS enhancements (owner ideas)
- **Description:** More than one room/slug on a single deploy without SaaS billing (SaaS dashboard multi-queue experience).
- **Key paths / routes:** auth /dashboard, instances table, instanceResolver, server/db
- **Apps:** auth, server, admin
- **Migration complexity:** Very high
- **Notes:** Owner flagged for discussion in checklist export. Overlaps Postgres multi-tenant + auth dash rows; bigger than polling swap.

## New for OSS

### Donation banner (guest queue)
- **Category:** New for OSS
- **Description:** Persistent on-brand banner on guest queue linking to sponsor/donate URL; configurable dismiss per session.
- **Key paths / routes:** client guest shell
- **Apps:** client
- **Migration complexity:** Low
- **Notes:** OSS product goal: visible support CTAs without spam patterns.

### Donation footer (bigscreen + guest)
- **Category:** New for OSS
- **Description:** Footer row on /display and guest queue with short donate copy + external link.
- **Key paths / routes:** client/src/components/Display.jsx, App.jsx
- **Apps:** client
- **Migration complexity:** Low
- **Notes:** Owner-requested prominent donation surfacing.

### Donation nudge in instance admin
- **Category:** New for OSS
- **Description:** Settings panel section: link to support project; optional reminder after config save.
- **Key paths / routes:** admin Configuration
- **Apps:** admin
- **Migration complexity:** Low
- **Notes:** Non-modal nudge in admin Configuration or dedicated About.

### Donation link in README/onboarding
- **Category:** New for OSS
- **Description:** Self-host setup docs point to donation once; not billing.
- **Key paths / routes:** README.md, QUICKSTART.md
- **Apps:** docs
- **Migration complexity:** Low
- **Notes:** Documentation only.

## Summary counts

- **Do:** 66
- **Don't:** 46
- **Maybe:** 11
- **New for OSS (listed under Do):** 4
