#!/usr/bin/env bash
# Restore PostgreSQL from a backup made by scripts/backup-server.sh.
# Destructive: replaces the contents of the target database.
set -euo pipefail

ROOT="$(cd "$(dirname "$0")/.." && pwd)"
# shellcheck source=deploy/common.sh
source "$ROOT/scripts/deploy/common.sh"

if [[ -z "${1:-}" ]]; then
  echo "Usage: SPOTIQUEUE_RESTORE_CONFIRM=1 bash scripts/restore-server.sh <backup-dir-or.sql.gz>" >&2
  exit 1
fi
if [[ "${SPOTIQUEUE_RESTORE_CONFIRM:-}" != "1" ]]; then
  echo "Refusing to replace the database without SPOTIQUEUE_RESTORE_CONFIRM=1" >&2
  exit 1
fi

if [[ -f "$1" ]]; then
  DUMP_PATH="$(realpath "$1")"
elif [[ -f "$1/spotiqueue.sql.gz" ]]; then
  DUMP_PATH="$(realpath "$1/spotiqueue.sql.gz")"
else
  echo "No spotiqueue.sql.gz at: $1" >&2
  exit 1
fi
gzip -t "$DUMP_PATH"

cd "$ROOT"
load_env
UNIT="${SPOTIQUEUE_SYSTEMD_UNIT:-spotiqueue}"
STOPPED=0

if [[ "${SPOTIQUEUE_RESTORE_LEAVE_SERVICE:-}" != "1" ]] && service_active "$UNIT"; then
  echo "==> systemctl stop ${UNIT}"
  run_systemctl stop "$UNIT"
  STOPPED=1
fi

echo "==> restore ${DUMP_PATH}"
if [[ -n "${SPOTIQUEUE_BACKUP_PG_DB:-}" ]]; then
  DB_NAME="$SPOTIQUEUE_BACKUP_PG_DB"
  DB_OWNER="${SPOTIQUEUE_RESTORE_DB_OWNER:-spotiqueue}"
  for name in "$DB_NAME" "$DB_OWNER"; do
    [[ "$name" =~ ^[A-Za-z_][A-Za-z0-9_]*$ ]] || { echo "Invalid database or owner name: $name" >&2; exit 1; }
  done
  sudo -u postgres psql -v ON_ERROR_STOP=1 <<SQL
SELECT pg_terminate_backend(pid) FROM pg_stat_activity WHERE datname = '${DB_NAME}' AND pid <> pg_backend_pid();
DROP DATABASE IF EXISTS ${DB_NAME};
CREATE DATABASE ${DB_NAME} OWNER ${DB_OWNER};
SQL
  gunzip -c "$DUMP_PATH" | sudo -u postgres psql -q -v ON_ERROR_STOP=1 -d "$DB_NAME" -c "SET ROLE ${DB_OWNER}" -f - >/dev/null
else
  : "${DATABASE_URL:?DATABASE_URL is not set}"
  # One transaction, so a failed restore leaves the current data in place.
  {
    echo "DROP SCHEMA public CASCADE;"
    echo "CREATE SCHEMA public;"
    gunzip -c "$DUMP_PATH"
  } | psql "$DATABASE_URL" -q -v ON_ERROR_STOP=1 --single-transaction >/dev/null
fi

if [[ "${SPOTIQUEUE_RESTORE_SKIP_MIGRATIONS:-}" != "1" ]]; then
  echo "==> apply pending SQL migrations"
  node "$ROOT/scripts/run-migrations.mjs"
fi

if [[ "$STOPPED" -eq 1 && "${SPOTIQUEUE_RESTORE_NO_START:-}" != "1" ]]; then
  echo "==> systemctl start ${UNIT}"
  run_systemctl start "$UNIT"
fi

echo "Restore complete."
