# Owner checklist decisions (2026-12-26)

Applied to `plans/SAAS_TO_OSS_MIGRATION.md`. Export: 43 changed rows from `spotiqueue-oss-checklist-changes.csv`.

## Strategic themes

1. **Multi-instance OSS** like SaaS (dashboard, create/delete queues, account vs instance settings).
2. **Single-origin path routing** instead of dash/admin subdomains; slug editable, no vanity redirect layer.
3. **Friends/family self-host** (no legal pages, no Public API, no integrator handoff).
4. **Full host auth** except email signup verification, account overview/DSAR, account deletion, SMTP.
5. **Settings in account UI** (BYOK, env vars, OAuth apps).
6. **GitHub-centric updates** (releases, optional UI update, optional main/webhook).
7. **Guest auth flexibility:** OAuth link consent plus optional local guest username/password.

## Row-level log

See CSV for full columns. Summary of recommendation toggles:

| Feature | Was | Now |
|---------|-----|-----|
| Guest footer legal + contact | Maybe | Don't |
| Demo mode | Maybe | Do |
| OAuth link consent | Maybe | Do |
| Hosted guest-auth handoff | Maybe | Don't |
| Identity + vanity URL | Maybe | Do |
| Danger zone / delete queue | Maybe | Do |
| Legacy admin password login | Maybe | Do |
| Email signup + verification | Maybe | Don't |
| Email login + remember me | Maybe | Do |
| Google / GitHub platform login | Maybe | Do |
| TOTP / WebAuthn / password reset | Maybe | Do |
| Dashboard + create queue wizard | Maybe | Do |
| Account hub overview | Maybe | Don't |
| Session management | Maybe | Do |
| Account deletion | Maybe | Don't |
| Release notes (account) | Maybe | Do (rescope to GitHub) |
| Public API (all four rows) | Maybe | Don't |
| Legal (all four pages) | Do | Don't |
| Gallery from CDN | Maybe | Don't |
| SMTP/OAuth platform settings UI | Maybe | Do (account settings) |
| Vanity alias redirects | Maybe | Don't |
| Status probes / maintenance mode | Maybe | Do |
| Transactional email | Maybe | Don't |
| Account-synced theme | Maybe | Do |
| ARCHITECTURE.md multi-app | Maybe | Don't |

Comments-only (recommendation unchanged): Spotify connect (BYOK in account), Linked services (guest accounts), Postgres (if multi-queue), host routing (paths), env UI (account), per-queue CSS (later), ACCESS_FLOWS (minimal file).