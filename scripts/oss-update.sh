#!/usr/bin/env bash
set -euo pipefail
ROOT="$(cd "$(dirname "$0")/.." && pwd)"
cd "$ROOT"
git fetch origin
git pull --ff-only
npm run install:all
npm run build
echo "SpotiQueue sources updated; restart your Node service (systemd/compose) to load the new build."