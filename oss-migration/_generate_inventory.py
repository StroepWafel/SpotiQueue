#!/usr/bin/env python3
"""One-off generator for SaaS→OSS migration inventory. Run from repo root."""
import csv
import json
import html
from pathlib import Path

OUT = Path(__file__).resolve().parent

# recommendation: Do | Don't | Maybe
# category groups the markdown sections
ROWS = [
    # --- New for OSS ---
    ("New for OSS", "Donation banner (guest queue)", "Persistent on-brand banner on guest queue linking to sponsor/donate URL; configurable dismiss per session.", "Do", "OSS product goal: visible support CTAs without spam patterns.", "client guest shell", "client", "Low"),
    ("New for OSS", "Donation footer (bigscreen + guest)", "Footer row on /display and guest queue with short donate copy + external link.", "Do", "Owner-requested prominent donation surfacing.", "client/src/components/Display.jsx, App.jsx", "client", "Low"),
    ("New for OSS", "Donation nudge in instance admin", "Settings panel section: link to support project; optional reminder after config save.", "Do", "Non-modal nudge in admin Configuration or dedicated About.", "admin Configuration", "admin", "Low"),
    ("New for OSS", "Donation link in README/onboarding", "Self-host setup docs point to donation once; not billing.", "Do", "Documentation only.", "README.md, QUICKSTART.md", "docs", "Low"),

    # --- Guest queue & bigscreen ---
    ("Guest queue", "Guest queue page", "Search, URL paste, request tracks, now playing, up-next list, owner/admin link when session matches.", "Do", "Core product; partial in OSS at /.", "client/{slug} or /, client/src/App.jsx", "client, server", "Medium (slug routing + Postgres)"),
    ("Guest queue", "Bigscreen / TV display", "Full-screen now playing, lyrics, aura, up-next, QR, layout resize; public without guest OAuth.", "Do", "OSS has /display; SaaS uses /{slug}/bigscreen with theming.", "client/src/components/Display.jsx", "client, server", "Low–Medium"),
    ("Guest queue", "Song lists guest page", "Whitelist/blacklist browse, search, request-a-song when enabled.", "Do", "Not in current OSS workspace.", "/{slug}/songs, server guest song list routes", "client, server", "High"),
    ("Guest queue", "Queue grace period + undo", "Confirm/cancel pending add; undo last N queued songs.", "Do", "Production config keys; verify OSS queue.js parity.", "server/routes/queue.js, config", "server, admin", "Medium"),
    ("Guest queue", "Vote bump (Pro in SaaS)", "Configurable vote thresholds moving tracks up queue.", "Do", "Include unlocked in OSS (no plan gate).", "admin Live queue, server/routes/queue.js", "admin, server", "Medium"),
    ("Guest queue", "Downvoting toggle", "Separate config for downvotes vs up-only.", "Do", "OSS may have partial voting_enabled only.", "instance config, Queue.jsx", "client, admin", "Low"),
    ("Guest queue", "Song whitelist search filter", "When allowlist on, search only returns allowlisted tracks.", "Do", "SaaS guest_whitelist + song lists.", "server/routes/queue.js", "server", "Medium"),
    ("Guest queue", "Rate-limit redirect to admin", "429 shows link to admin when config enabled.", "Do", "Small UX feature.", "instance config, client App", "client", "Low"),
    ("Guest queue", "Custom rate-limit message", "Pro-gated message text on cooldown in SaaS.", "Do", "Ship enabled in OSS.", "rate_limit_custom_message_* config", "admin, client", "Low"),
    ("Guest queue", "Queue time estimates", "Guest/bigscreen ETA copy for queue length and per-song.", "Do", "Pro-gated in SaaS; enable in OSS.", "guest_show_* bigscreen_show_* config", "client", "Medium"),
    ("Guest queue", "Guest footer legal + contact", "Terms/privacy links and mailto contact on queue.", "Don't", "Self-hosters need policies; contact may be env-specific.", "client footer", "client", "Low"),
    ("Guest queue", "Mobile ad slots (free tier)", "AdSlot on guest queue for non-Pro owners when ads_enabled.", "Don't", "SaaS monetization; not for self-host OSS.", "client AdSlot", "client", "N/A"),
    ("Guest queue", "Demo mode (/demo)", "Client-mocked queue without backend.", "Do", "Useful for GH pages demo; optional in self-host.", "client/src/demo/", "client", "Low"),

    # --- Guest auth ---
    ("Guest auth", "Device fingerprinting", "Cookie-based FP, cooldowns, blocks.", "Do", "In OSS today.", "server/routes/fingerprint.js", "server", "Low"),
    ("Guest auth", "Require username", "Display name gate before queueing.", "Do", "In OSS.", "fingerprint generate, App.jsx", "client, server", "Low"),
    ("Guest auth", "Google guest OAuth", "Optional gate; apex callback middleware.", "Do", "OSS has google-auth; SaaS uses guest_oauth_states.", "server/routes/google-auth.js, guest OAuth flows", "server", "Medium"),
    ("Guest auth", "GitHub guest OAuth", "Pro-required option in SaaS.", "Do", "Include in OSS without plan gate.", "server guest github, lib/guestAuthModes", "server, client", "Medium"),
    ("Guest auth", "Discord guest OAuth", "Pro-required option in SaaS.", "Do", "Include in OSS without plan gate.", "server guest discord", "server, client", "Medium"),
    ("Guest auth", "Platform session autofill", "Logged-in host OAuth links pre-fill guest identity.", "Maybe", "Single-user OSS may skip; multi-user dash may keep.", "guest bridge in ACCESS_FLOWS §8", "auth, client", "Medium"),
    ("Guest auth", "OAuth link consent", "/oauth/link-consent after guest OAuth while signed in.", "Do", "Only if platform accounts exist in OSS fork.", "auth /oauth/link-consent", "auth, client", "Medium"),
    ("Guest auth", "Hosted guest-auth handoff page", "Public API integrator guest sign-in at /{slug}/guest-auth.", "Don't", "Only if Public API ships in OSS.", "client GuestAuthHandoffPage, guest-auth routes", "client, server", "High"),

    # --- Instance admin ---
    ("Instance admin", "Admin shell + tab navigation", "Owner UI at /{slug}/admin with ?p= tabs.", "Do", "OSS uses separate port + password; SaaS uses platform session.", "admin/src/AdminRoot.jsx", "admin", "High (auth model)"),
    ("Instance admin", "Spotify connect tab", "Per-instance Spotify user OAuth; BYOK at account level in SaaS.", "Do", "OSS: admin SpotifyConnect + env tokens.", "admin SpotifyConnect, server/routes/auth.js", "admin, server", "Medium"),
    ("Instance admin", "Live queue management", "Now playing control, skip, clear queues, reorder, ban/block from queue.", "Do", "Not in OSS workspace.", "admin LiveQueue.jsx", "admin, server", "High"),
    ("Instance admin", "QR code + share URL", "Custom queue URL override, QR PNG, share image.", "Do", "OSS has QrCode component.", "admin QrCode", "admin", "Low"),
    ("Instance admin", "Prequeue moderation", "Approve/decline pending requests.", "Do", "In OSS.", "PrequeueManagement", "admin, server", "Low"),
    ("Instance admin", "Device management", "List, block, reset cooldown, history.", "Do", "In OSS.", "DeviceManagement", "admin, server", "Low"),
    ("Instance admin", "Guest allowlist (invite-only)", "Pro feature: approved devices/emails/OAuth ids.", "Do", "Unlock in OSS.", "admin GuestAllowlist", "admin, server", "High"),
    ("Instance admin", "Banned tracks", "Manual ban list by Spotify ID.", "Do", "In OSS BannedTracks.", "BannedTracks", "admin, server", "Low"),
    ("Instance admin", "Song lists (whitelist/blacklist/requests)", "Playlist import, auto_push, guest requests.", "Do", "Major SaaS surface; absent OSS.", "admin SongLists, song_playlists tables", "admin, server", "High"),
    ("Instance admin", "Queue theming", "Built-in SpotiQueue themes + custom palettes light/dark.", "Do", "Pro-gated in SaaS; core brand experience.", "admin ?p=theme, lib/queueTheme", "admin, client", "High"),
    ("Instance admin", "Configuration panel", "All instance toggles: queue, voting, aura, limits, guest auth modes, song lists visibility.", "Do", "OSS Configuration.jsx subset.", "Configuration.jsx, server/config", "admin, server", "Medium"),
    ("Instance admin", "Identity + vanity URL", "Display name and Pro vanity alias via dashboard API.", "Do", "OSS: single instance; vanity optional.", "PATCH /api/platform/instances", "auth, admin", "Medium"),
    ("Instance admin", "Statistics dashboard", "Basic + advanced analytics charts.", "Do", "OSS has Stats; SaaS splits Free/Pro depth.", "Stats.jsx, /api/admin/stats", "admin", "Medium"),
    ("Instance admin", "Danger zone / delete queue", "Reset data, delete instance.", "Do", "OSS reset-all-data; delete instance is SaaS multi-tenant.", "admin danger, platform instances API", "admin, server", "Medium"),
    ("Instance admin", "Admin product tour", "Locked walkthrough on first admin open.", "Do", "SaaS tours; valuable for OSS onboarding.", "lib/productTour, admin", "admin", "Medium"),
    ("Instance admin", "Legacy admin password login", "Local password + TOTP session (OSS style).", "Do", "May remain for single-tenant; SaaS uses platform session.", "server admin login (OSS)", "admin, server", "Low"),

    # --- Auth & account (host) ---
    ("Host account", "Email signup + verification", "Create account, verify email before dashboard.", "Don't", "OSS may use single admin password instead.", "auth /signup, platform-auth", "auth, server", "High"),
    ("Host account", "Email login + remember me", "Password login with rate limits.", "Do", "Optional if dash SPA omitted.", "auth /login", "auth", "Medium"),
    ("Host account", "Google platform login/signup", "OAuth for host accounts.", "Do", "Optional for self-host.", "platform google OAuth", "auth, server", "Medium"),
    ("Host account", "GitHub platform login/signup", "OAuth via apex guest callback multiplex.", "Do", "Optional for self-host.", "platform github OAuth", "auth, server", "Medium"),
    ("Host account", "TOTP 2FA (account)", "Authenticator enroll, backup codes.", "Do", "Good for exposed dash hosts.", "auth security panel", "auth, server", "Medium"),
    ("Host account", "WebAuthn security keys", "Passkey login after TOTP.", "Do", "Optional hardening.", "auth webauthn routes", "auth, server", "Medium"),
    ("Host account", "Password reset / change", "Forgot flow + in-account change.", "Do", "With email SMTP configured.", "auth forgot/reset", "auth, server", "Medium"),
    ("Host account", "Dashboard (multi-queue)", "List/create/rename/delete instances.", "Do", "OSS typically one queue; could simplify.", "auth /dashboard", "auth", "High"),
    ("Host account", "Create queue wizard", "/queues/new with BYOK check and Spotify authorize.", "Do", "Merge into first-run for single-tenant.", "auth queues/new", "auth", "Medium"),
    ("Host account", "Account hub overview", "Plan info, DSAR download link, tour retake.", "Don't", "Strip billing/plan; keep export optional.", "auth /account?p=overview", "auth", "Medium"),
    ("Host account", "Account Spotify BYOK", "Save encrypted Client ID/Secret per account.", "Do", "SaaS model; OSS uses .env today.", "account spotify credentials", "auth, server", "Medium"),
    ("Host account", "Linked services", "Link Google/GitHub/Discord for guest autofill.", "Maybe", "If platform accounts kept.", "account linked-services", "auth", "Medium"),
    ("Host account", "Session management", "List/revoke sessions.", "Do", "If dash auth retained.", "account sessions", "auth, server", "Low"),
    ("Host account", "Account deletion", "Email-confirmed delete with TOTP.", "Don't", "Less critical for self-host single user.", "account delete", "auth, server", "Low"),
    ("Host account", "Account product tour", "Dashboard walkthrough.", "Do", "If dash SPA ships in OSS.", "account tour status", "auth", "Medium"),
    ("Host account", "Release notes (account)", "Read notes; Pro webhook notify.", "Do", "Webhook SaaS-specific; reading notes optional.", "auth /release-notes", "auth, server", "Low"),
    ("Host account", "Feedback form", "POST /api/feedback to operator.", "Don't", "Sends to SpotiQueue ops; self-hosters use own channels.", "auth dashboard footer", "auth, server", "N/A"),
    ("Host account", "Signup/signup waitlist gates", "Invite-only beta, closed signups.", "Don't", "Platform operator control.", "signupGate.js, signup-waitlist", "server", "N/A"),

    # --- Billing & plans ---
    ("Billing & plans", "Stripe checkout + portal", "Pro subscription purchase and management.", "Don't", "SaaS revenue.", "/api/platform/billing/*, webhooks", "auth, server", "N/A"),
    ("Billing & plans", "Lemon Squeezy webhook (legacy)", "Residual LS subscription handling.", "Don't", "SaaS migration path only.", "server/utils/lemonSqueezy.js", "server", "N/A"),
    ("Billing & plans", "Free vs Pro entitlements engine", "Paywall, grandfathering, feature masks.", "Don't", "Replace with all features on or OSS feature flags.", "server/utils/userPlan.js", "server", "N/A"),
    ("Billing & plans", "Founding supporter month", "Trial grant, modals, discount coupons.", "Don't", "SaaS growth mechanic.", "foundingTrial.js", "auth, server", "N/A"),
    ("Billing & plans", "Pro/Business waitlist", "Marketing waitlist forms.", "Don't", "SaaS.", "POST /api/platform/waitlist", "client, server", "N/A"),
    ("Billing & plans", "Pricing + plan compare pages", "/pricing, /pricing/compare marketing.", "Don't", "SaaS marketing.", "client marketing routes", "client", "N/A"),
    ("Billing & plans", "Over-cap queue lockout", "Extra queues frozen when plan lapses.", "Don't", "Multi-tenant billing enforcement.", "plan_queue_limit", "server, admin", "N/A"),
    ("Billing & plans", "Priority support threads", "Account billing tab support chat.", "Don't", "Operator-to-customer SaaS support.", "pro-support routes", "auth, server", "N/A"),

    # --- Public API ---
    ("Public API", "REST v1 guest-equivalent API", "Bearer API keys, /api/v1/{slug}/*.", "Don't", "Product feature for integrators; heavy scope.", "server/routes/public-api-v1.js", "server", "High"),
    ("Public API", "API key management UI", "Developer tab: keys, permissions matrix.", "Don't", "Depends on Public API in OSS.", "auth developer-api panel", "auth", "High"),
    ("Public API", "Hosted guest-auth for integrators", "start/exchange handoff codes.", "Don't", "Coupled to Public API.", "guest-auth public-api routes", "server, client", "High"),
    ("Public API", "Integrator docs site", "/docs/public-api/v1 static reference.", "Don't", "Ship if API ships.", "client PublicApiDocsPage, docs/public-api", "client, docs", "Medium"),

    # --- Spotify & server ---
    ("Spotify integration", "Search, add to queue, now playing", "Spotify Web API with refresh tokens.", "Do", "Core; in OSS.", "server/utils/spotify.js, routes/queue.js", "server", "Low"),
    ("Spotify integration", "Synced lyrics (LRCLIB)", "Now playing and bigscreen lyrics.", "Do", "In OSS.", "server/utils/lyrics.js", "server", "Low"),
    ("Spotify integration", "Album art proxy", "Allowlisted CDN proxy for album-art.", "Do", "SaaS security hardening.", "GET /{slug}/api/album-art", "server", "Low"),
    ("Spotify integration", "Pending queue locks / expiry", "1s timer processing grace-period adds.", "Do", "In OSS queue.js.", "server/routes/queue.js", "server", "Low"),
    ("Spotify integration", "Max song duration filter", "Reject overly long tracks.", "Do", "Instance config.", "instance config", "server, admin", "Low"),
    ("Spotify integration", "Explicit content filter", "ban_explicit config.", "Do", "In OSS.", "config", "admin", "Low"),
    ("Spotify integration", "Account-level encrypted BYOK", "Encrypt Spotify app secrets at rest.", "Maybe", "OSS uses .env; Postgres encryption for multi-user.", "server/utils/encryption.js", "server", "Medium"),
    ("Spotify integration", "Shared platform Spotify credentials", "Operator-provided fallback creds + rate limits.", "Don't", "SaaS operator convenience.", "platform settings spotify", "server", "N/A"),

    # --- Legal ---
    ("Legal & policies", "Terms of Service page", "Host-facing legal at /terms.", "Don't", "Adapt for self-host; source in legal-files-policies.", "legal-files-policies, client /terms", "client", "Low (copy edit)"),
    ("Legal & policies", "Privacy policy page", "/privacy.", "Don't", "Self-hosters must publish.", "legal-files-policies", "client", "Low"),
    ("Legal & policies", "Data retention policy", "/data-retention.", "Don't", "Self-host disclosure.", "legal-files-policies", "client", "Low"),
    ("Legal & policies", "Hosting provider policy", "/hosting-policy for self-hosters.", "Don't", "Explains host responsibilities.", "legal-files-policies", "client", "Low"),
    ("Legal & policies", "Policy change blast email", "Platform-admin batch notify all users.", "Don't", "SaaS operator broadcast.", "platform-admin policy-notify", "platform-admin", "N/A"),

    # --- Marketing ---
    ("Marketing site", "Landing + core marketing SPA", "Routes: /, /what-is, /use-cases, /gallery, /compare.", "Don't", "Promotes spotiqueue.com SaaS.", "client/src/marketing/", "client", "N/A"),
    ("Marketing site", "Long-form SEO articles", "Static HTML guides under /how-it-works, /faq, etc.", "Don't", "SaaS acquisition; OSS uses README/docs.", "marketing-pages/", "client", "N/A"),
    ("Marketing site", "Gallery from CDN index", "Screenshot gallery for marketing.", "Don't", "Could become docs only.", "client/public/gallery/", "client", "Low"),
    ("Marketing site", "Landing queue count stat", "Hydrated public-config queue count.", "Don't", "SaaS social proof.", "landingQueueStats.js", "server", "N/A"),
    ("Marketing site", "Service shutdown notice", "Global banner when service winding down.", "Don't", "SaaS operator.", "serviceShutdown", "server, client", "N/A"),

    # --- Platform admin ---
    ("Platform admin", "Platform-admin SPA", "Superadmin on admin.* host.", "Don't", "Multi-tenant ops.", "platform-admin/", "platform-admin", "N/A"),
    ("Platform admin", "Users directory + grants", "Ban, Pro grant, founding month, delete.", "Don't", "Operator only.", "platform-admin /users", "platform-admin, server", "N/A"),
    ("Platform admin", "Instances directory", "Cross-tenant instance edit.", "Don't", "Operator only.", "platform-admin /instances", "platform-admin", "N/A"),
    ("Platform admin", "Feedback inbox", "Dashboard feedback triage.", "Don't", "Operator only.", "platform-admin /feedback", "platform-admin", "N/A"),
    ("Platform admin", "Pro support inbox", "Reply to paying customers.", "Don't", "Operator only.", "platform-admin /pro-support", "platform-admin", "N/A"),
    ("Platform admin", "Release notes publisher", "Publish account release notes + webhooks.", "Don't", "SaaS comms; OSS uses CHANGELOG.", "platform-admin /release-notes", "platform-admin", "N/A"),
    ("Platform admin", "Product settings", "pricing_enabled, paywall, ads, founding trial.", "Don't", "SaaS product ops.", "settings/product", "platform-admin", "N/A"),
    ("Platform admin", "Signup allowlist + invites", "Beta access control.", "Don't", "SaaS gating.", "settings/access", "platform-admin", "N/A"),
    ("Platform admin", "SMTP / OAuth platform settings UI", "Configure platform email and OAuth apps.", "Do", "Self-host uses env files instead.", "settings/email, settings/oauth", "platform-admin", "Medium"),
    ("Platform admin", "Device-trusted admin login", "Email code for new platform-admin devices.", "Don't", "Operator security model.", "platform-admin login chain", "platform-admin", "N/A"),

    # --- Infrastructure ---
    ("Infrastructure", "Multi-tenant Postgres + migrations", "users, instances, instance_config, etc.", "Maybe", "OSS today: SQLite single-tenant; migration is major.", "server/db/migrations/", "server", "Very high"),
    ("Infrastructure", "Host-based routing (apex/dash/admin)", "Hardened runtime host types.", "Maybe", "OSS: simple ports or single host.", "server/utils/domains.js", "server", "High"),
    ("Infrastructure", "Instance slug resolver", "/:{slug}/api middleware.", "Maybe", "OSS can use fixed path or single slug.", "instanceResolver", "server", "High"),
    ("Infrastructure", "Vanity alias redirects", "302 from pretty slug to permanent slug.", "Don't", "Nice-to-have self-host.", "instance_aliases", "server", "Medium"),
    ("Infrastructure", "GET /api/status dependency probes", "Uptime monitor endpoint with billing/email probes.", "Do", "Useful for self-host monitoring; strip billing.", "server status route", "server", "Low"),
    ("Infrastructure", "Maintenance mode", "Global maintenance flag.", "Do", "Optional env for self-host.", "maintenance.js", "server", "Low"),
    ("Infrastructure", "Transactional email (SMTP)", "Verify, reset, delete emails.", "Don't", "Only if dash accounts enabled.", "server/utils/email.js", "server", "Medium"),
    ("Infrastructure", "Env variables admin UI", "Edit .env from admin (OSS has EnvVariables).", "Do", "Present in OSS admin.", "admin EnvVariables", "admin", "Low"),
    ("Infrastructure", "Docker / compose / deploy docs", "Container and PM2 deployment.", "Do", "In OSS repo.", "Dockerfile, DEPLOYMENT.md", "docs", "Low"),
    ("Infrastructure", "Cloudflare tunnel guide", "Expose without port forward.", "Do", "OSS doc CLOUDFLARE_TUNNEL.md.", "CLOUDFLARE_TUNNEL.md", "docs", "Low"),

    # --- Future / not shipped ---
    ("Future (SaaS plans)", "Full karaoke mode", "Documented future Pro feature.", "Maybe", "Not production-complete per future features README.", "future features/full-karaoke-mode.md", "n/a", "TBD"),
    ("Future (SaaS plans)", "Custom domains per queue", "Paid custom domain routing.", "Don't", "SaaS hosted feature.", "future features/custom-domains.md", "n/a", "N/A"),
    ("Future (SaaS plans)", "Per-queue custom CSS", "Pro theming extension.", "Maybe", "Could merge with theme system.", "future features/per-queue-custom-css.md", "admin", "TBD"),
    ("Future (SaaS plans)", "Business tier + Soundtrack.io", "Venue licensing integration.", "Don't", "SaaS product line.", "future features/business-tier-soundtrack.md", "n/a", "N/A"),
    ("Future (SaaS plans)", "Advertising architecture", "Free-tier ad slots beyond guest footer.", "Don't", "SaaS monetization.", "future features/advertising-free-tier.md", "client", "N/A"),

    # --- Theming & UX chrome ---
    ("Theming & UX", "SpotiQueue default theme + built-ins", "Sunset, Ocean, Berry palettes.", "Do", "Brand experience for self-hosters.", "lib/queueTheme, admin theme tab", "admin, client", "Medium"),
    ("Theming & UX", "Account-synced light/dark/compact", "Theme stored on user row, shared across dash/admin/guest.", "Do", "OSS: local theme toggle only today.", "PUT /api/platform/theme, compact-mode", "auth, client", "Medium"),
    ("Theming & UX", "Immersive aura mode", "Album-color bigscreen/guest accents.", "Do", "Pro-gated in SaaS.", "aura_enabled, useAuraColor", "client", "Low"),
    ("Theming & UX", "Lyrics delay offset", "Configurable sync nudge.", "Do", "Instance config lyrics_delay_seconds.", "config, Display", "client", "Low"),

    # --- Docs & operator ---
    ("Documentation", "ACCESS_FLOWS + API reference", "Internal route maps for SaaS.", "Maybe", "Adapt for OSS topology; valuable for contributors.", "docs/ACCESS_FLOWS.md, docs/API.md", "docs", "Medium (rewrite)"),
    ("Documentation", "OAUTH redirect matrix doc", "BYO callback URLs.", "Do", "Self-hosters need exact URIs.", "docs/OAUTH.md", "docs", "Low"),
    ("Documentation", "ARCHITECTURE.md multi-app layout", "Four SPAs + server.", "Don't", "OSS may document two SPAs only.", "docs/ARCHITECTURE.md", "docs", "Low"),

    # --- Owner ideas (decide via checklist export) ---
    ("OSS enhancements (owner ideas)", "WebSockets for live guest/admin UI", "Push queue, votes, and now-playing snapshots instead of client HTTP polling.", "Maybe", "Worth it long term but a separate chunk from SaaS parity: WS hub on Node, per-room subscribe, reconnect, and fallback polling. Server still needs Spotify reads on a timer (no Spotify push for queue state). Touches guest, display, admin live views.", "client/src/lib/pollIntervals.js, GuestQueueContext.jsx, server/index.js", "client, admin, server", "High"),
    ("OSS enhancements (owner ideas)", "Multiple queue instances on one self-host", "More than one room/slug on a single deploy without SaaS billing (SaaS dashboard multi-queue experience).", "Maybe", "Owner flagged for discussion in checklist export. Overlaps Postgres multi-tenant + auth dash rows; bigger than polling swap.", "auth /dashboard, instances table, instanceResolver, server/db", "auth, server, admin", "Very high"),
]

def esc(s):
    return html.escape(s, quote=True)

def write_markdown():
    sections = [
        ("Move to OSS (DO)", "Do"),
        ("SaaS-only (DON'T)", "Don't"),
        ("Gray / configurable (MAYBE)", "Maybe"),
        ("New for OSS", None),
    ]
    lines = [
        "# SpotiQueue SaaS to OSS feature inventory",
        "",
        "Source audit: SpotiQueue Prod (private SaaS codebase) via `docs/ACCESS_FLOWS.md`, `docs/API.md`, `PRODUCT.md`, and this workspace OSS tree (`client/`, `admin/`, `server/`).",
        "",
        "Legend: **Complexity** is migration effort into the public OSS repo (Low / Medium / High / Very high), not calendar time.",
        "",
    ]
    for title, rec_filter in sections:
        lines.append(f"## {title}")
        lines.append("")
        if rec_filter:
            subset = [r for r in ROWS if r[3] == rec_filter]
        else:
            subset = [r for r in ROWS if r[0] == "New for OSS"]
        for cat, name, desc, rec, rationale, paths, apps, complexity in subset:
            lines.append(f"### {name}")
            lines.append(f"- **Category:** {cat}")
            lines.append(f"- **Description:** {desc}")
            lines.append(f"- **Key paths / routes:** {paths}")
            lines.append(f"- **Apps:** {apps}")
            lines.append(f"- **Migration complexity:** {complexity}")
            lines.append(f"- **Notes:** {rationale}")
            lines.append("")
    lines.append("## Summary counts")
    lines.append("")
    for label, rec in [("Do", "Do"), ("Don't", "Don't"), ("Maybe", "Maybe")]:
        lines.append(f"- **{label}:** {sum(1 for r in ROWS if r[3] == rec)}")
    lines.append(f"- **New for OSS (listed under Do):** {sum(1 for r in ROWS if r[0] == 'New for OSS')}")
    lines.append("")
    (OUT / "FEATURE_INVENTORY.md").write_text("\n".join(lines), encoding="utf-8")

def write_csv_seed():
    path = OUT / "checklist-seed.csv"
    with path.open("w", newline="", encoding="utf-8") as f:
        w = csv.writer(f)
        w.writerow(["category", "feature", "recommendation", "rationale", "key_files_routes", "apps", "complexity"])
        for row in ROWS:
            cat, name, desc, rec, rationale, paths, apps, complexity = row
            w.writerow([cat, name, rec, rationale, paths, apps, complexity])

def write_html():
    data = []
    for i, row in enumerate(ROWS):
        cat, name, desc, rec, rationale, paths, apps, complexity = row
        data.append({
            "id": i,
            "category": cat,
            "feature": name,
            "description": desc,
            "recommendation": rec,
            "rationale": rationale,
            "paths": paths,
            "apps": apps,
            "complexity": complexity,
        })
    data_json = json.dumps(data, ensure_ascii=False)
    html_doc = f"""<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1" />
  <title>SpotiQueue SaaS to OSS migration checklist</title>
  <style>
    :root {{
      --bg: #f4f4f5;
      --card: #fff;
      --text: #18181b;
      --muted: #52525b;
      --border: #d4d4d8;
      --do: #166534;
      --dont: #991b1b;
      --maybe: #a16207;
      --accent: #15803d;
    }}
    * {{ box-sizing: border-box; }}
    body {{
      margin: 0;
      font-family: system-ui, -apple-system, Segoe UI, Roboto, Ubuntu, sans-serif;
      background: var(--bg);
      color: var(--text);
      line-height: 1.45;
    }}
    header {{
      background: var(--card);
      border-bottom: 1px solid var(--border);
      padding: 1rem 1.25rem;
      position: sticky;
      top: 0;
      z-index: 2;
    }}
    h1 {{ margin: 0 0 0.35rem; font-size: 1.25rem; font-weight: 650; }}
  h1 + p {{ margin: 0; color: var(--muted); font-size: 0.9rem; }}
    .toolbar {{
      display: flex;
      flex-wrap: wrap;
      gap: 0.5rem;
      align-items: center;
      margin-top: 0.75rem;
    }}
    input[type="search"], select {{
      padding: 0.4rem 0.55rem;
      border: 1px solid var(--border);
      border-radius: 6px;
      font: inherit;
      background: #fff;
    }}
    input[type="search"] {{ min-width: 12rem; flex: 1; }}
    button {{
      font: inherit;
      padding: 0.45rem 0.75rem;
      border-radius: 6px;
      border: 1px solid var(--border);
      background: #fff;
      cursor: pointer;
    }}
    button.primary {{ background: var(--accent); color: #fff; border-color: var(--accent); }}
    button:active {{ transform: scale(0.98); }}
    main {{ padding: 1rem 1.25rem 2rem; }}
    .meta {{ font-size: 0.85rem; color: var(--muted); margin-bottom: 0.75rem; }}
    table {{
      width: 100%;
      border-collapse: collapse;
      background: var(--card);
      border: 1px solid var(--border);
      font-size: 0.88rem;
    }}
    th, td {{
      border: 1px solid var(--border);
      padding: 0.5rem 0.55rem;
      vertical-align: top;
      text-align: left;
    }}
    th {{ background: #fafafa; position: sticky; top: 5.5rem; z-index: 1; }}
    tr.hidden {{ display: none; }}
    .badge {{
      display: inline-block;
      font-size: 0.75rem;
      font-weight: 600;
      padding: 0.15rem 0.45rem;
      border-radius: 4px;
      text-transform: uppercase;
      letter-spacing: 0.02em;
    }}
    .badge.Do {{ background: #dcfce7; color: var(--do); }}
    .badge.Dont {{ background: #fee2e2; color: var(--dont); }}
    .badge.Maybe {{ background: #fef9c3; color: var(--maybe); }}
    tr.row-changed {{ background: #fffbeb; }}
    .rec-toggle {{
      display: flex;
      flex-wrap: wrap;
      gap: 0.25rem;
      margin-bottom: 0.35rem;
    }}
    .rec-btn {{
      font-size: 0.75rem;
      padding: 0.25rem 0.5rem;
      border-radius: 4px;
      border: 1px solid var(--border);
      background: #fff;
      cursor: pointer;
      font-weight: 600;
    }}
    .rec-btn.active[data-val="Do"] {{ background: #dcfce7; color: var(--do); border-color: #86efac; }}
    .rec-btn.active[data-val="Don't"] {{ background: #fee2e2; color: var(--dont); border-color: #fca5a5; }}
    .rec-btn.active[data-val="Maybe"] {{ background: #fef9c3; color: var(--maybe); border-color: #fde047; }}
    .rec-default {{ margin: 0; font-size: 0.75rem; color: var(--muted); }}
    textarea.comment {{
      width: 100%;
      min-height: 3.5rem;
      font: inherit;
      padding: 0.35rem;
      border: 1px solid var(--border);
      border-radius: 4px;
      resize: vertical;
    }}
    .paths {{ font-family: ui-monospace, SFMono-Regular, Menlo, Consolas, monospace; font-size: 0.8rem; color: var(--muted); }}
    @media (max-width: 900px) {{
      table, thead, tbody, th, td, tr {{ display: block; }}
      th {{ position: static; }}
      tr {{ border-bottom: 8px solid var(--bg); }}
      td {{ border: none; border-bottom: 1px solid var(--border); }}
      td::before {{
        content: attr(data-label);
        font-weight: 600;
        display: block;
        margin-bottom: 0.25rem;
        font-size: 0.75rem;
        color: var(--muted);
        text-transform: uppercase;
      }}
    }}
  </style>
</head>
<body>
  <header>
    <h1>SpotiQueue SaaS to OSS migration checklist</h1>
    <p>Toggle Do / Don't / Maybe where you disagree, add comments, then export <strong>changes only</strong> and send back for revision.</p>
    <div class="toolbar">
      <input type="search" id="search" placeholder="Search feature, paths, rationale…" aria-label="Search" />
      <select id="filterRec" aria-label="Filter by recommendation">
        <option value="">All recommendations</option>
        <option value="Do">Do</option>
        <option value="Don't">Don't</option>
        <option value="Maybe">Maybe</option>
      </select>
      <select id="filterCat" aria-label="Filter by category">
        <option value="">All categories</option>
      </select>
      <button type="button" class="primary" id="exportTxt">Export changes (.txt)</button>
      <button type="button" id="exportCsv">Export changes (.csv)</button>
    </div>
  </header>
  <main>
    <p class="meta" id="rowCount"></p>
    <table>
      <thead>
        <tr>
          <th>Category</th>
          <th>Feature</th>
          <th>Recommendation</th>
          <th>Rationale</th>
          <th>Key files / routes</th>
          <th>Owner comment</th>
        </tr>
      </thead>
      <tbody id="tbody"></tbody>
    </table>
  </main>
  <script>
    const ROWS = {data_json};

    const tbody = document.getElementById('tbody');
    const filterRec = document.getElementById('filterRec');
    const filterCat = document.getElementById('filterCat');
    const search = document.getElementById('search');
    const rowCount = document.getElementById('rowCount');

    const categories = [...new Set(ROWS.map(r => r.category))].sort();
    categories.forEach(c => {{
      const o = document.createElement('option');
      o.value = c;
      o.textContent = c;
      filterCat.appendChild(o);
    }});

    const REC_OPTIONS = ['Do', "Don't", 'Maybe'];

    function getCurrentRec(rowId) {{
      const tr = tbody.querySelector('tr[data-id="' + rowId + '"]');
      if (!tr) return '';
      const active = tr.querySelector('.rec-btn.active');
      return active ? active.dataset.val : tr.dataset.defaultRec;
    }}

    function rowIsChanged(row) {{
      const tr = tbody.querySelector('tr[data-id="' + row.id + '"]');
      if (!tr) return false;
      const ta = tr.querySelector('textarea.comment');
      const comment = ta ? ta.value.trim() : '';
      return comment.length > 0 || getCurrentRec(row.id) !== row.recommendation;
    }}

    function refreshRowState(tr) {{
      const id = Number(tr.dataset.id);
      const row = ROWS.find(r => r.id === id);
      if (!row) return;
      tr.classList.toggle('row-changed', rowIsChanged(row));
      tr.dataset.rec = getCurrentRec(row.id);
    }}

    function buildRecToggle(row) {{
      const wrap = document.createElement('div');
      const group = document.createElement('div');
      group.className = 'rec-toggle';
      group.setAttribute('role', 'group');
      group.setAttribute('aria-label', 'Recommendation for ' + row.feature);
      REC_OPTIONS.forEach(val => {{
        const btn = document.createElement('button');
        btn.type = 'button';
        btn.className = 'rec-btn' + (val === row.recommendation ? ' active' : '');
        btn.dataset.val = val;
        btn.textContent = val;
        btn.addEventListener('click', () => {{
          group.querySelectorAll('.rec-btn').forEach(b => b.classList.remove('active'));
          btn.classList.add('active');
          const rowTr = group.closest('tr');
          if (rowTr) refreshRowState(rowTr);
          applyFilters();
          updateChangeCount();
        }});
        group.appendChild(btn);
      }});
      const hint = document.createElement('p');
      hint.className = 'rec-default';
      hint.textContent = 'Default: ' + row.recommendation;
      wrap.appendChild(group);
      wrap.appendChild(hint);
      return wrap;
    }}

    function render() {{
      tbody.innerHTML = '';
      ROWS.forEach(row => {{
        const tr = document.createElement('tr');
        tr.dataset.id = String(row.id);
        tr.dataset.defaultRec = row.recommendation;
        tr.dataset.rec = row.recommendation;
        tr.dataset.cat = row.category;
        tr.dataset.searchBlob = (
          row.category + ' ' + row.feature + ' ' + row.description + ' ' +
          row.rationale + ' ' + row.paths + ' ' + row.apps + ' ' + row.complexity
        ).toLowerCase();

        const cells = [
          ['Category', row.category],
          ['Feature', '<strong>' + escapeHtml(row.feature) + '</strong><br><span style="color:#52525b;font-size:0.82rem">' + escapeHtml(row.description) + '</span>'],
          ['Recommendation', null],
          ['Rationale', escapeHtml(row.rationale)],
          ['Key files', '<span class="paths">' + escapeHtml(row.paths) + '</span><br><span style="font-size:0.8rem;color:#52525b">Apps: ' + escapeHtml(row.apps) + ' · ' + escapeHtml(row.complexity) + '</span>'],
          ['Comment', '<textarea class="comment" data-comment-id="' + row.id + '" aria-label="Comment for ' + escapeHtml(row.feature) + '"></textarea>']
        ];
        cells.forEach(([label, html]) => {{
          const td = document.createElement('td');
          td.dataset.label = label;
          if (label === 'Recommendation') td.appendChild(buildRecToggle(row));
          else td.innerHTML = html;
          tr.appendChild(td);
        }});
        const ta = tr.querySelector('textarea.comment');
        ta.addEventListener('input', () => {{
          refreshRowState(tr);
          updateChangeCount();
        }});
        tbody.appendChild(tr);
      }});
      applyFilters();
      updateChangeCount();
    }}

    function escapeHtml(s) {{
      const d = document.createElement('div');
      d.textContent = s;
      return d.innerHTML;
    }}

    function applyFilters() {{
      const q = search.value.trim().toLowerCase();
      const rec = filterRec.value;
      const cat = filterCat.value;
      let visible = 0;
      tbody.querySelectorAll('tr').forEach(tr => {{
        let show = true;
        if (rec && tr.dataset.rec !== rec) show = false;
        if (cat && tr.dataset.cat !== cat) show = false;
        if (q && !tr.dataset.searchBlob.includes(q)) show = false;
        tr.classList.toggle('hidden', !show);
        if (show) visible++;
      }});
      const changed = ROWS.filter(row => rowIsChanged(row)).length;
      rowCount.textContent = 'Showing ' + visible + ' of ' + ROWS.length + ' rows · ' + changed + ' changed (ready to export)';
    }}

    function updateChangeCount() {{
      applyFilters();
    }}

    function collectChangedRows() {{
      return ROWS.filter(row => rowIsChanged(row)).map(row => {{
        const ta = tbody.querySelector('textarea[data-comment-id="' + row.id + '"]');
        const comment = ta ? ta.value : '';
        const ownerRec = getCurrentRec(row.id);
        return {{
          ...row,
          default_recommendation: row.recommendation,
          owner_recommendation: ownerRec,
          recommendation_changed: ownerRec !== row.recommendation,
          comment
        }};
      }});
    }}

    function download(filename, text, mime) {{
      const blob = new Blob([text], {{ type: mime }});
      const a = document.createElement('a');
      a.href = URL.createObjectURL(blob);
      a.download = filename;
      a.click();
      URL.revokeObjectURL(a.href);
    }}

    document.getElementById('exportTxt').addEventListener('click', () => {{
      const changed = collectChangedRows();
      if (!changed.length) {{
        window.alert('No changes to export. Add a comment or change a recommendation toggle.');
        return;
      }}
      const lines = [
        'SpotiQueue SaaS to OSS checklist changes export',
        'Generated: ' + new Date().toISOString(),
        'Rows: ' + changed.length + ' (comments and/or toggled recommendations only)',
        ''
      ];
      changed.forEach((r, i) => {{
        lines.push('--- Change ' + (i + 1) + ' ---');
        lines.push('Category: ' + r.category);
        lines.push('Feature: ' + r.feature);
        lines.push('Default recommendation: ' + r.default_recommendation);
        lines.push('Your recommendation: ' + r.owner_recommendation);
        lines.push('Recommendation changed: ' + (r.recommendation_changed ? 'yes' : 'no'));
        lines.push('Rationale: ' + r.rationale);
        lines.push('Key files: ' + r.paths);
        lines.push('Apps: ' + r.apps);
        lines.push('Complexity: ' + r.complexity);
        lines.push('Description: ' + r.description);
        lines.push('Owner comment: ' + (r.comment || '(empty)'));
        lines.push('');
      }});
      download('spotiqueue-oss-checklist-changes.txt', lines.join('\\n'), 'text/plain;charset=utf-8');
    }});

    document.getElementById('exportCsv').addEventListener('click', () => {{
      const changed = collectChangedRows();
      if (!changed.length) {{
        window.alert('No changes to export. Add a comment or change a recommendation toggle.');
        return;
      }}
      const headers = [
        'category', 'feature', 'default_recommendation', 'owner_recommendation',
        'recommendation_changed', 'rationale', 'key_files_routes', 'apps', 'complexity',
        'description', 'owner_comment'
      ];
      const escCsv = v => {{
        const s = String(v ?? '');
        if (/[",\\n]/.test(s)) return '"' + s.replace(/"/g, '""') + '"';
        return s;
      }};
      const lines = [headers.join(',')];
      changed.forEach(r => {{
        lines.push([
          r.category, r.feature, r.default_recommendation, r.owner_recommendation,
          r.recommendation_changed ? 'yes' : 'no', r.rationale, r.paths, r.apps, r.complexity,
          r.description, r.comment
        ].map(escCsv).join(','));
      }});
      download('spotiqueue-oss-checklist-changes.csv', lines.join('\\n'), 'text/csv;charset=utf-8');
    }});

    search.addEventListener('input', applyFilters);
    filterRec.addEventListener('change', applyFilters);
    filterCat.addEventListener('change', applyFilters);

    render();
  </script>
</body>
</html>
"""
    (OUT / "checklist.html").write_text(html_doc, encoding="utf-8")

def write_readme():
    text = """# SpotiQueue SaaS to OSS migration pack

This folder inventories SpotiQueue Prod SaaS features against what self-hosters need in the public OSS repo (`stroepwafel/spotiqueue`).

## Files

| File | Purpose |
|------|---------|
| `FEATURE_INVENTORY.md` | Full categorized inventory with paths, apps, and migration complexity |
| `checklist.html` | Interactive review table (open in any browser; no CDN) |
| `checklist-seed.csv` | Same rows without comments for spreadsheet review |

## How to use the checklist

1. Open `checklist.html` locally (double-click or `python3 -m http.server` from this folder).
2. Read each row. Use **Search** and the **Category** / **Recommendation** filters to narrow the list.
3. Enter owner notes in the **Owner comment** textarea on each row.
4. Toggle **Do / Don't / Maybe** when you disagree with the default; add comments on rows you want to discuss.
5. Click **Export changes (.txt)** or **Export changes (.csv)**. Only rows with a comment and/or a changed toggle are included.
6. Send the export back for a revised inventory pass (update `FEATURE_INVENTORY.md` and regenerate seed/checklist if needed).

## Review workflow

- **Do**: ship to OSS (paying customer experience, minus operator-only surfaces).
- **Don't**: leave SaaS-only (billing, marketing funnel, platform-admin, multi-tenant ops).
- **Maybe**: env-gated, simplified, or optional for single-tenant self-host.
- **New for OSS**: intentional donation/support CTAs (owner request), not billing.

## Audit sources

- `docs/ACCESS_FLOWS.md`, `docs/API.md`, `docs/ARCHITECTURE.md`, `PRODUCT.md` (production)
- `legal-files-policies/`, `future features/`, `platform-admin/`, `auth/`, `client/`, `admin/`, `server/` (production)
- OSS workspace: `client/`, `admin/`, `server/` on `main`

`_generate_inventory.py` can rebuild `FEATURE_INVENTORY.md`, `checklist-seed.csv`, and `checklist.html` after row edits.

## Migration plan (locked decisions)

Implementation plan: [`plans/SAAS_TO_OSS_MIGRATION.md`](../plans/SAAS_TO_OSS_MIGRATION.md). Owner decisions digest: [`OWNER_DECISIONS.md`](OWNER_DECISIONS.md).

## Commit attribution (ports from SaaS)

When committing ported SaaS functionality into OSS, include in the **commit message body** (three lines):

Ported with AI assistance from Production SpotiQueue into this OSS tree.
AI was used to adapt features here from the human code faster than a full manual port.
This was done as a majority of the SaaS code was incompatible with the OSS code, since the program underwent a major rewrite
"""
    (OUT / "README.md").write_text(text, encoding="utf-8")

def main():
    write_markdown()
    write_csv_seed()
    write_html()
    write_readme()
    do = sum(1 for r in ROWS if r[3] == "Do")
    dont = sum(1 for r in ROWS if r[3] == "Don't")
    maybe = sum(1 for r in ROWS if r[3] == "Maybe")
    print(f"Wrote {len(ROWS)} rows: Do={do}, Don't={dont}, Maybe={maybe}")

if __name__ == "__main__":
    main()