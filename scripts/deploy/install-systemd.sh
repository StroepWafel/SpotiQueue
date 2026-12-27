#!/usr/bin/env bash
# Install the SpotiQueue service and its update service.
#   sudo bash scripts/deploy/install-systemd.sh
# The service runs as SPOTIQUEUE_APP_USER, by default the owner of this checkout.
set -euo pipefail

ROOT="$(cd "$(dirname "$0")/../.." && pwd)"
UNIT="${SPOTIQUEUE_SYSTEMD_UNIT:-spotiqueue}"
UNIT="${UNIT%.service}"

if [[ "$(id -u)" -ne 0 ]]; then
  echo "Run as root: sudo bash scripts/deploy/install-systemd.sh" >&2
  exit 1
fi
[[ "$UNIT" =~ ^[A-Za-z0-9_-]+$ ]] || { echo "Invalid SPOTIQUEUE_SYSTEMD_UNIT" >&2; exit 1; }
[[ -d "$ROOT/.git" ]] || { echo "$ROOT is not a git checkout." >&2; exit 1; }
[[ -f "$ROOT/.env" ]] || { echo "Create $ROOT/.env first." >&2; exit 1; }

APP_USER="${SPOTIQUEUE_APP_USER:-$(stat -c %U "$ROOT")}"
if [[ "$APP_USER" == "root" ]]; then
  APP_USER="${SUDO_USER:-spotiqueue}"
  [[ "$APP_USER" != "root" ]] || APP_USER=spotiqueue
fi
if ! id "$APP_USER" >/dev/null 2>&1; then
  useradd --system --create-home --shell /usr/sbin/nologin "$APP_USER"
fi
APP_GROUP="${SPOTIQUEUE_APP_GROUP:-$(id -gn "$APP_USER")}"

NODE_BIN="$(command -v node || true)"
[[ -n "$NODE_BIN" ]] || { echo "node was not found on PATH." >&2; exit 1; }
SYSTEMCTL="$(command -v systemctl)"
for tool in git curl flock pg_dump psql gzip; do
  command -v "$tool" >/dev/null 2>&1 || { echo "$tool is required for updates." >&2; exit 1; }
done

echo "==> ownership ${APP_USER}:${APP_GROUP} on ${ROOT}"
chown -R "$APP_USER:$APP_GROUP" "$ROOT"
chmod 600 "$ROOT/.env"
install -d -o "$APP_USER" -g "$APP_GROUP" -m 750 "$ROOT/.deploy"

NODE_DIR="$(dirname "$NODE_BIN")"
SERVICE_PATH="${NODE_DIR}:/usr/local/sbin:/usr/local/bin:/usr/sbin:/usr/bin:/sbin:/bin"

cat > "/etc/systemd/system/${UNIT}.service" <<UNITFILE
[Unit]
Description=SpotiQueue
After=network-online.target postgresql.service
Wants=network-online.target

[Service]
Type=simple
User=${APP_USER}
Group=${APP_GROUP}
WorkingDirectory=${ROOT}
Environment=NODE_ENV=production
Environment=SPOTIQUEUE_SYSTEMD_UNIT=${UNIT}
Environment=PATH=${SERVICE_PATH}
ExecStart=${NODE_BIN} server/index.oss.js
Restart=always
RestartSec=5
TimeoutStopSec=30

[Install]
WantedBy=multi-user.target
UNITFILE

cat > "/etc/systemd/system/${UNIT}-update.service" <<UNITFILE
[Unit]
Description=SpotiQueue update
After=network-online.target

[Service]
Type=oneshot
User=${APP_USER}
Group=${APP_GROUP}
WorkingDirectory=${ROOT}
Environment=SPOTIQUEUE_SYSTEMD_UNIT=${UNIT}
Environment=PATH=${SERVICE_PATH}
ExecStart=/bin/bash -c 'exec bash scripts/update-prod.sh > .deploy/update.log 2>&1'
TimeoutStartSec=1h
UNITFILE

SUDOERS="/etc/sudoers.d/${UNIT}-update"
TMP_SUDOERS="$(mktemp)"
cat > "$TMP_SUDOERS" <<RULES
${APP_USER} ALL=(root) NOPASSWD: ${SYSTEMCTL} restart ${UNIT}, ${SYSTEMCTL} stop ${UNIT}, ${SYSTEMCTL} start ${UNIT}, ${SYSTEMCTL} start --no-block ${UNIT}-update.service
RULES
visudo -cf "$TMP_SUDOERS" >/dev/null
install -m 440 -o root -g root "$TMP_SUDOERS" "$SUDOERS"
rm -f "$TMP_SUDOERS"

systemctl daemon-reload
systemctl enable "$UNIT"
systemctl restart "$UNIT"
echo "Installed ${UNIT}.service and ${UNIT}-update.service for ${APP_USER}."
