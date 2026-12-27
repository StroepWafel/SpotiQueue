#!/usr/bin/env bash
# Print SpotiQueue service logs that look like errors from the last N days (default 7).
# Run on the host where systemd captures the Node process.
set -euo pipefail

DAYS="${1:-7}"
CANDIDATES=()
if [[ -n "${SPOTIQUEUE_SYSTEMD_UNIT:-}" ]]; then
  CANDIDATES+=("$SPOTIQUEUE_SYSTEMD_UNIT")
else
  CANDIDATES+=(spotiqueue spotiqueue-dev)
fi

pick_unit() {
  for u in "${CANDIDATES[@]}"; do
    if systemctl list-unit-files "${u}.service" --no-legend 2>/dev/null | grep -q .; then
      echo "$u"
      return 0
    fi
  done
  return 1
}

echo "==> SpotiQueue units (active / loaded):"
systemctl list-units 'spotiqueue*' --all --no-pager 2>/dev/null || true
echo ""

UNIT=""
if UNIT="$(pick_unit)"; then
  echo "==> Using unit: ${UNIT}.service (override with SPOTIQUEUE_SYSTEMD_UNIT)"
else
  echo "==> No spotiqueue.service or spotiqueue-dev.service unit file found." >&2
  echo "    If you use PM2: pm2 logs spotiqueue --lines 500" >&2
  echo "    If the unit has another name: SPOTIQUEUE_SYSTEMD_UNIT=myunit bash $0 ${DAYS}" >&2
  exit 1
fi

echo ""
systemctl status "${UNIT}" --no-pager -l 2>/dev/null | head -n 15 || true

RAW_COUNT="$(journalctl -u "$UNIT" --since "${DAYS} days ago" --no-pager 2>/dev/null | wc -l | tr -d ' ')"
echo ""
echo "==> Total journal lines for ${UNIT} in last ${DAYS} days: ${RAW_COUNT}"
if [[ "$RAW_COUNT" == "0" ]]; then
  echo "    No journal history for this unit. Common causes:" >&2
  echo "    - Service never started, or unit name differs (see list above)" >&2
  echo "    - App runs under PM2 or a manual node session instead of systemd" >&2
  echo "    - Host was rebuilt / journal vacuumed since last run" >&2
  exit 0
fi

echo ""
echo "==> priority err..alert (systemd error priority and above)"
journalctl -u "$UNIT" --since "${DAYS} days ago" -p err..alert --no-pager || true

echo ""
echo "==> app error/warn JSON and crash event names"
MATCHED="$(journalctl -u "$UNIT" --since "${DAYS} days ago" --no-pager \
  | grep -E '"level":"(error|warn)"|level=ERROR|level=WARN|uncaught_exception|unhandled_rejection|express_unhandled_error|server_shutdown|server_start_failed|migrations_failed|oss_update_start_failed' \
  || true)"
if [[ -z "$MATCHED" ]]; then
  echo "(no lines matched error filters; showing last 40 log lines instead)"
  journalctl -u "$UNIT" -n 40 --no-pager
else
  printf '%s\n' "$MATCHED"
fi
