#!/usr/bin/env bash
# Stop whatever is listening on the SpotiQueue port.
PORT="${1:-${PORT:-3000}}"
PIDS="$(lsof -ti "tcp:${PORT}" -sTCP:LISTEN || true)"
if [ -z "$PIDS" ]; then
  echo "Nothing is listening on port ${PORT}."
  exit 0
fi
echo "Stopping process ${PIDS} on port ${PORT}..."
kill $PIDS
