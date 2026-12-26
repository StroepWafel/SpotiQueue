# SpotiQueue SaaS to OSS migration pack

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
