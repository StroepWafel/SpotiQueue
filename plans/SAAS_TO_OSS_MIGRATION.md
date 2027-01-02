# SaaS to OSS migration (StroepWafel decisions)

**Status:** Planning locked from checklist export (2026-12-26).  
**Sources:** `oss-migration/FEATURE_INVENTORY.md`, owner export `spotiqueue-oss-checklist-changes.csv` (43 rows).  
**Production reference:** SpotiQueue Prod (private SaaS codebase). **Target:** `stroepwafel/spotiqueue` (OSS).

## Goals

1. Replicate the **paying-customer queue experience** (guest queue, bigscreen, instance admin, Spotify, lists, themes, voting) without SaaS billing, marketing funnel, or platform-operator tooling.
2. **OSS host model:** Friends-and-family self-host, not a commercial hosted product. No public legal policy suite required on the guest UI.
3. **Multi-queue on one deploy:** Dashboard to create/list/delete instances; account-level vs instance-level settings like SaaS (BYOK, env, theme sync). Postgres migrations only if SQLite cannot support this model cleanly.
4. **Path-based single origin** on one `<domain>` (no dash/admin subdomains):
   - `<domain>/account` — host account (dashboard, settings, auth).
   - `<domain>/<QueueID>` — guest queue for that instance.
   - `<domain>/<QueueID>/admin` — instance admin for that queue.
   - **QueueID** is the permanent public id: any URL-safe string the owner chooses at create time. It is **not** replaced by numeric ids, hashed tokens, or vanity redirects when the page loads. What you pick is what stays in the URL.
   - Guest queue shows a **small admin control** (desktop + mobile) linking to `/<QueueID>/admin` only when this device has an authenticated **host/admin session** for that queue. Otherwise hidden.
   - Skip separate vanity-alias redirect layer (no 302 from "pretty" slug to another id).
5. **No Public API v1** or integrator guest-auth handoff in OSS; self-hosters own the frontend.
6. **Release awareness + updates:** GitHub release/check UI, optional one-click update, optional track `main` with webhook, not SaaS release-note webhooks.
7. **Demo mode** only for GitHub Pages static demo (`client/src/demo/`), not default self-host.

## Commit attribution (required on migration commits)

Migration commits that port or adapt SpotiQueue Prod code must state in the **commit message body**:

```text
Ported with AI assistance from Production SpotiQueue into this OSS tree.
AI was used to adapt features here from the human code faster than a full manual port.
This was done as a majority of the SaaS code was incompatible with the OSS code, since the program underwent a major rewrite
```

Use a short subject line as usual; keep the body disclaimer on each substantive port commit (not on typo-only or doc-only edits unless requested).

## Locked exclusions (owner: Don't)

| Area | Feature | Note |
|------|---------|------|
| Guest queue | Footer legal + contact | Non-commercial self-host |
| Guest auth | Hosted guest-auth handoff | Self-hosters edit their own UI |
| Public API | REST v1, keys UI, integrator guest-auth, docs site | Entire integrator surface out |
| Legal | Terms, privacy, retention, hosting policy pages | Friends/family, not commercial |
| Marketing | Gallery CDN index | Images live in GitHub repo |
| Host account | Email signup + verification | Use login/OAuth path instead |
| Host account | Account hub overview / DSAR | DB export is operator's job |
| Host account | Account deletion flow | Out of scope |
| Infrastructure | Transactional email (SMTP) | Owner set Don't (no verify/reset email) |
| Infrastructure | Vanity alias redirects | Change primary slug instead |
| Documentation | ARCHITECTURE.md four-SPA layout doc | Don't ship that doc shape |
| ACCESS_FLOWS | Full topology explorer UI | Minimal link list file only |

## Locked inclusions (owner flipped to Do or confirmed Do)

| Area | Feature | Owner notes |
|------|---------|-------------|
| Guest queue | Demo `/demo` | GH Pages demo only |
| Guest auth | OAuth link consent | Local guest username/password is deferred to a later release |
| Instance admin | Spotify connect | BYOK in **account settings**, not only `.env` |
| Instance admin | Identity / display name | Part of **multi-instance** model |
| Instance admin | Danger zone / delete queue | Required with multi-instance |
| Instance admin | Account session sign-in | Replaces the legacy admin password and TOTP. Signed-out visitors go to `/account/login` |
| Host account | Email login, Google/GitHub OAuth | One admin account per install, created on first visit |
| Host account | TOTP, WebAuthn, password reset/change | Hardening for exposed hosts |
| Host account | Dashboard + create queue wizard | Multi-queue |
| Host account | Session management | With dash |
| Host account | Release notes panel | **GitHub releases** since last update; UI update button; optional auto-update; optional follow `main` + webhook |
| Host account | Linked services | Tied to guest account story |
| Platform settings | SMTP / OAuth UI | Port as **account/settings** UI, not platform-admin |
| Infrastructure | `/api/status` probes | Strip billing probes |
| Infrastructure | Maintenance mode | Env/UI flag |
| Infrastructure | Env variables admin UI | Move to **account settings** |
| Theming | Account-synced light/dark/compact | Sync admin + guest across devices; **smooth** theme transition |
| Future | Per-queue custom CSS | Deferred ("to do later") |

## Architecture decisions (Maybe, owner comments)

| Topic | Decision |
|-------|----------|
| Postgres + migrations | **Default: Postgres** when porting Prod multi-instance schema (see DB section below). SQLite only if you intentionally ship a reduced single-file deploy and accept extra rewrite. |
| Host routing | **Locked:** `/account`, `/<QueueID>`, `/<QueueID>/admin`; stable QueueID strings (see goal 4). |
| ACCESS_FLOWS + API.md | **Minimal** rewrite: routes/links file, no interactive explorer |
| WebSockets / multi-instance ideas | See `oss-migration` rows "OSS enhancements (owner ideas)"; WS post-parity |

## Phased implementation

### Database (owner question: SQLite vs Postgres)

**Recommendation: Postgres** for this migration.

- You are porting SpotiQueue Prod’s **multi-instance + account** model, not bolting queues onto today’s single-tenant SQLite OSS. Prod migrations, queries, and types are already Postgres-shaped; staying on SQLite means re-deriving schema and re-testing concurrency paths you already solved on Prod.
- Friends-and-family scale still fits one small Postgres container (Compose: app + Postgres). Ops cost is modest; port cost is much lower.
- **When SQLite is better:** a deliberate “one binary, one `.sqlite` file, no database service” SKU with a **narrower** feature set and no promise of Prod parity. That is a different product slice, not the plan you locked in the checklist.

**Decision for implementation (owner confirmed):** **Postgres** with Prod-style `users` / `instances` / `instance_config` (billing columns stripped). SQLite is out of scope for this migration. Keep legacy SQLite OSS docs only as historical reference unless you later ship a lite edition.

### Phase 0: Foundation

- [x] Document target URL map (`/account`, `/<QueueID>`, `/<QueueID>/admin`, stable QueueID, conditional admin chip on guest).
- [x] Choose DB: **Postgres** for multi-queue port (rationale above).
- [x] Add `COMMIT_ATTRIBUTION.md` pointer in `oss-migration/README.md` (this section).
- [x] Regenerate `oss-migration/checklist.html` defaults from `_generate_inventory.py` after row updates.

### Phase 1: Auth + multi-instance data model

- [x] Port `users`, `instances`, `instance_config` model from production (trim billing columns).
- [x] Auth dash: login (email, Google, GitHub), sessions, TOTP, WebAuthn, password change (no signup verification flow, no SMTP).
- [x] Dashboard: list/create/rename/delete instances; create queue wizard with Spotify authorize.
- [x] Account settings: BYOK Spotify app credentials, env editor (from admin EnvVariables), OAuth app config UI (from platform-admin settings pattern).
- [x] **Checkpoint:** Create second instance, open admin for each, no billing calls (verified: no Lemon Squeezy / Stripe routes in OSS tree; manual Postgres smoke on host).

### Phase 2: Instance admin + guest parity (core product)

- [x] Port SaaS admin tabs: live queue, song lists, allow/block, theme tab, configuration, stats, device management, prequeue, QR.
- [x] Guest queue + bigscreen with queue themes.
- [x] Guest auth: fingerprint, optional OAuth, oauth link consent.
- [x] Instance admin uses the account session. The legacy admin password was removed in Phase 5.
- [x] **Checkpoint:** `npm run test:unit`; smoke guest add/vote and admin skip.

### Phase 3: OSS-specific product

- [x] Release checker: poll GitHub releases/API; notify in account UI.
- [x] Update flow: documented manual update + optional UI trigger (scripted pull/restart); optional webhook/auto-update behind toggles.
- [x] Demo mode build target for GH Pages only.
- [x] Account-synced theme with smooth CSS transition across guest/admin.
- [x] **Checkpoint:** Update check shows fake/newer release in dev; theme persists across browser.

### Phase 4: Docs and cleanup

- [x] Minimal ACCESS_FLOWS/API route list for OSS topology.
- [x] Remove or gate legal routes on guest footer.
- [x] Drop Public API routes and marketing gallery from default build.
- [x] README/QUICKSTART for self-host path layout.

### Phase 5: Account experience

- [x] Single admin account. `server/utils/userAdmin.js` `createFirstAdmin` and `POST /api/platform/bootstrap` reject creation once any user exists. Existing multi-user installs keep every account.
- [x] Password rule is a minimum of 8 characters in `server/utils/password.js` and `auth/src/lib/password.js`, with a confirm field on create, change and reset.
- [x] Session cookie `secure` follows the connection (`server/utils/sessionCookies.js`) so HTTP installs stay signed in.
- [x] `auth/` rebuilt on the SaaS auth app design: sign-in shell, dashboard, create queue, settings sidebar (`?p=`) and Updates. SaaS-only features are left out.
- [x] Host settings (`/account/settings?p=host`) edit log level, remembered device lifetime and the Spotify redirect override, and show the startup environment.
- [x] Dashboard default queue for the site root via `/api/platform/instances/preferences/default-queue`.
- [x] `/{slug}/admin` uses the account session (`server/middleware/adminSession.js`) and sends signed-out visitors to `/account/login`.
- [x] **Checkpoint:** `npm run test:unit`, `npm run build`, and a browser pass from fresh install through instance admin.

### Phase 6: Remaining OSS fixes

- [x] `GET /{slug}/api/queue/current` returns a `spotify` availability state instead of a 500 when Spotify is unusable, and the guest page explains it.
- [x] The admin Environment tab is replaced by Host settings (`/admin/host`), backed by the same platform settings as `/account/settings?p=host`.
- [x] Admin confirmations and errors use in-app dialogs.
- [x] Google and GitHub each use one fixed callback under `/api/oauth/{provider}/callback`, with one-time server-side state in `oauth_states`.
- [x] README, DEPLOYMENT, QUICKSTART and env.example describe the multi-queue Postgres setup.

### Phase 7: Guest and admin styling

- [x] `client/` and `admin/` use the SaaS and account styling through `shared/product-theme.css` and `shared/compact-mode.css`.
- [x] Guest queue, display mode and song lists follow the SaaS layouts. Display mode supports light and dark.
- [x] Instance admin uses the SaaS header, sidebar and page layouts, including collapsible configuration sections and a save bar.
- [x] Theme and compact mode stay in sync across the account, guest and admin apps.
- [x] The default queue theme uses the product palette, and the other presets recolor both light and dark.

### Phase 8: Not-found pages and admin sidebar

- [x] Unknown queue slugs show a not-found page on the guest queue, display mode, song lists and instance admin, and return HTTP 404 in production.
- [x] The admin sidebar links to account settings as **System settings**.
- [x] The admin tour is removed.

### Phase 9: Guest identity

- [x] Local guest username and password login is removed. `004_remove_local_guest_login.sql` drops its columns and config.
- [x] Guest routes read the device id only from the `fingerprint_id` cookie.
- [x] Fingerprint validate and the admin device routes return only the fields the UI uses.

## Verification (ongoing)

- Every new/changed `server/routes/*` async handler: try/catch per `never-crash-on-request.mdc`.
- `npm run test:unit` and extend smoke when adding client-callable routes.
- No em dash in new UI copy (`no-ai-writing.mdc`).

## Related files

- `oss-migration/OWNER_DECISIONS.md` (export digest)
- `oss-migration/checklist.html` (interactive checklist)
- `cursor/stores/.../uploads/spotiqueue-oss-checklist-changes.csv` (canonical export archive)