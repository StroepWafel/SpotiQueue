#!/usr/bin/env bash
# Kept for installs that still point OSS_UPDATE_SCRIPT here. Use npm run update:prod.
set -euo pipefail
exec bash "$(dirname "$0")/update-prod.sh" "${OSS_UPDATE_REF:-}"
