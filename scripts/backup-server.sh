#!/usr/bin/env bash
# Dated PostgreSQL backup. Run before updates and on a schedule.
set -euo pipefail

ROOT="$(cd "$(dirname "$0")/.." && pwd)"
cd "$ROOT"
# shellcheck source=deploy/common.sh
source "$ROOT/scripts/deploy/common.sh"
load_env

BACKUP_ROOT="${SPOTIQUEUE_BACKUP_DIR:-$ROOT/backups}"
STAMP="$(date +%Y-%m-%d_%H%M%S)"
DEST="${BACKUP_ROOT}/${STAMP}"
KEEP_DAYS="${SPOTIQUEUE_BACKUP_KEEP_DAYS:-30}"
DUMP_PATH="$DEST/spotiqueue.sql.gz"

umask 077
mkdir -p "$DEST"
trap 'rm -rf "$DEST"' ERR

{
  echo "created_utc=$(date -u +%Y-%m-%dT%H:%M:%SZ)"
  echo "git_rev=${SPOTIQUEUE_BACKUP_REV:-$(git -C "$ROOT" rev-parse HEAD 2>/dev/null || echo unknown)}"
  echo "host=$(hostname)"
} > "$DEST/manifest.txt"

if [[ -n "${DATABASE_URL:-}" ]] && command -v pg_dump >/dev/null 2>&1; then
  echo "==> pg_dump -> ${DUMP_PATH}"
  pg_dump --no-owner --no-privileges "$DATABASE_URL" | gzip -c > "$DUMP_PATH"
elif [[ -n "${SPOTIQUEUE_BACKUP_PG_DB:-}" ]]; then
  echo "==> pg_dump ${SPOTIQUEUE_BACKUP_PG_DB} (postgres user) -> ${DUMP_PATH}"
  sudo -u postgres pg_dump --no-owner --no-privileges "$SPOTIQUEUE_BACKUP_PG_DB" | gzip -c > "$DUMP_PATH"
else
  echo "Backup failed. Install pg_dump and set DATABASE_URL in .env." >&2
  rm -rf "$DEST"
  exit 1
fi

if ! gzip -t "$DUMP_PATH" || [[ "$(gzip -l "$DUMP_PATH" | awk 'NR==2{print $2}')" == "0" ]]; then
  echo "Backup file is empty: ${DUMP_PATH}" >&2
  rm -rf "$DEST"
  exit 1
fi

BYTES="$(wc -c < "$DUMP_PATH" | tr -d ' ')"
echo "bytes=${BYTES}" >> "$DEST/manifest.txt"
echo "Backup written to ${DEST} (${BYTES} bytes compressed)"

if [[ "$KEEP_DAYS" =~ ^[0-9]+$ ]] && [[ "$KEEP_DAYS" -gt 0 ]]; then
  find "$BACKUP_ROOT" -mindepth 1 -maxdepth 1 -type d -name '????-??-??_??????' -mtime +"$KEEP_DAYS" -exec rm -rf {} +
fi
