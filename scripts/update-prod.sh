#!/usr/bin/env bash
# Update a git checkout run by systemd.
#   npm run update:prod                 latest release tag
#   npm run update:prod -- main         newest commit on main
#   npm run update:prod -- v1.2.3       a specific release tag
# The service keeps running while the update is prepared, then switches over in a short maintenance window.
set -euo pipefail

main() {
  ROOT="$(cd "$(dirname "$0")/.." && pwd)"
  cd "$ROOT"
  local owner
  owner="$(stat -c %U "$ROOT")"
  if [[ "$(id -u)" -eq 0 && "$owner" != "root" ]]; then
    # Keep the checkout owned by the service user.
    exec sudo -u "$owner" -H --preserve-env=SPOTIQUEUE_SYSTEMD_UNIT,SPOTIQUEUE_FORCE_BUILD,SPOTIQUEUE_SKIP_BACKUP,SPOTIQUEUE_BACKUP_DIR,OSS_UPDATE_TRIGGER \
      env "PATH=$PATH" bash "$ROOT/scripts/update-prod.sh" "$@"
  fi
  # shellcheck source=deploy/common.sh
  source "$ROOT/scripts/deploy/common.sh"
  load_env

  UNIT="${SPOTIQUEUE_SYSTEMD_UNIT:-spotiqueue}"
  UNIT="${UNIT%.service}"
  PORT_VALUE="${PORT:-3000}"
  HEALTH_URL="http://127.0.0.1:${PORT_VALUE}/api/health"
  MAINTENANCE_FLAG="$ROOT/.maintenance"
  STAGING="build.next"
  DRAIN_SEC="${SPOTIQUEUE_MAINTENANCE_DRAIN_SEC:-3}"
  FRONTENDS=(client admin auth)
  DEPLOY="$ROOT/.deploy"
  mkdir -p "$DEPLOY"

  exec 9>"$DEPLOY/update.lock"
  if ! flock -n 9; then
    echo "Another update is running." >&2
    exit 1
  fi

  REF="${1:-}"
  TRIGGER="${OSS_UPDATE_TRIGGER:-cli}"
  if [[ -z "$REF" && -f "$DEPLOY/update-request" ]]; then
    REF="$(sed -n 1p "$DEPLOY/update-request")"
    TRIGGER="$(sed -n 2p "$DEPLOY/update-request")"
    rm -f "$DEPLOY/update-request"
  fi
  [[ "$TRIGGER" =~ ^[a-z]+$ ]] || TRIGGER="cli"
  STARTED_AT="$(date -u +%Y-%m-%dT%H:%M:%SZ)"

  OLD_REV=""
  OLD_BRANCH=""
  PHASE="prepare"
  SWAPPED=0
  INSTALLED=0

  write_state() {
    local status="$1" message="${2:-}" finished=""
    [[ "$status" == "running" ]] || finished="$(date -u +%Y-%m-%dT%H:%M:%SZ)"
    node -e '
      const [status, trigger, ref, startedAt, finishedAt, message] = process.argv.slice(1);
      const state = { status, trigger, ref, startedAt };
      if (finishedAt) state.finishedAt = finishedAt;
      if (message) state.message = message;
      require("fs").writeFileSync(".deploy/update-state.json", JSON.stringify(state));
    ' "$status" "$TRIGGER" "${REF:-latest}" "$STARTED_AT" "$finished" "$message"
  }

  write_state running
  trap on_exit EXIT
  trap 'fail "The update was interrupted."' INT TERM

  if [[ -n "$REF" && ! "$REF" =~ ^[A-Za-z0-9][A-Za-z0-9._-]{0,63}$ ]]; then
    REF="invalid"
    fail "Invalid update target."
  fi

  echo "==> pre-flight"
  service_active "$UNIT" || fail "The ${UNIT} service is not running."
  health_ok || fail "SpotiQueue was not healthy before the update."
  if [[ -n "$(git status --porcelain --untracked-files=no)" ]]; then
    fail "The checkout has local changes. Commit or discard them first."
  fi

  OLD_REV="$(git rev-parse HEAD)"
  OLD_BRANCH="$(git symbolic-ref --quiet --short HEAD || true)"

  echo "==> git fetch origin"
  git fetch --quiet --tags --force origin

  if [[ -z "$REF" ]]; then
    REF="$(latest_tag)"
    [[ -n "$REF" ]] || fail "No release tag found."
    write_state running
  fi

  if [[ "$REF" == "main" ]]; then
    NEW_REV="$(git rev-parse --verify --quiet refs/remotes/origin/main)" || fail "origin/main was not found."
    echo "==> check out main (${NEW_REV:0:7})"
    git checkout --quiet -B main "$NEW_REV"
  else
    NEW_REV="$(git rev-parse --verify --quiet "refs/tags/${REF}^{commit}")" || fail "Release tag ${REF} was not found."
    echo "==> check out ${REF} (${NEW_REV:0:7})"
    git checkout --quiet --detach "$NEW_REV"
  fi

  if [[ "$OLD_REV" == "$NEW_REV" && "${SPOTIQUEUE_FORCE_BUILD:-}" != "1" ]]; then
    echo "Already on ${REF}."
    write_deploy_info
    write_state succeeded
    PHASE="done"
    return 0
  fi

  echo "==> install dependencies"
  INSTALLED=1
  install_deps

  if needs_frontend_build; then
    echo "==> build frontends into ${STAGING}/"
    clean_staging
    SPOTIQUEUE_BUILD_OUT_DIR="$STAGING" node scripts/build-production.mjs
    for pkg in "${FRONTENDS[@]}"; do
      [[ -f "$ROOT/$pkg/$STAGING/index.html" ]] || fail "The ${pkg} build is missing."
    done
  else
    echo "==> skip frontend build (no frontend changes)"
  fi

  if [[ "${SPOTIQUEUE_SKIP_BACKUP:-}" != "1" ]]; then
    echo "==> database backup"
    SPOTIQUEUE_BACKUP_REV="$OLD_REV" bash "$ROOT/scripts/backup-server.sh" || fail "The database backup failed."
  fi

  PHASE="cutover"
  echo "==> enable maintenance"
  touch "$MAINTENANCE_FLAG"
  sleep "$DRAIN_SEC"

  echo "==> run migrations"
  node scripts/run-migrations.mjs || fail "A database migration failed."

  swap_builds

  echo "==> restart ${UNIT}"
  run_systemctl restart "$UNIT" || fail "Could not restart ${UNIT}."
  rm -f "$MAINTENANCE_FLAG"

  echo "==> health check"
  local ok=0
  for _ in $(seq 1 20); do
    if health_ok; then ok=1; break; fi
    sleep 2
  done
  [[ "$ok" -eq 1 ]] || fail "SpotiQueue did not start after the update."

  write_deploy_info
  write_state succeeded
  PHASE="done"
  echo "Updated to ${REF}."
}

latest_tag() {
  git tag --list --sort=-v:refname "$@" | grep -E '^v?[0-9]+(\.[0-9]+)*$' | head -n 1 || true
}

write_deploy_info() {
  git rev-parse HEAD > "$DEPLOY/commit"
  local release="$REF"
  [[ "$REF" != "main" ]] || release="$(latest_tag --merged HEAD)"
  if [[ -n "$release" ]]; then
    echo "$release" > "$DEPLOY/release"
  else
    rm -f "$DEPLOY/release"
  fi
  echo "$REF" > "$DEPLOY/branch"
}

health_ok() {
  curl -sf --max-time 5 "$HEALTH_URL" 2>/dev/null | node -e '
    const body = JSON.parse(require("fs").readFileSync(0, "utf8"));
    process.exit(body.ok === true && body.maintenance !== true ? 0 : 1);
  ' 2>/dev/null
}

install_deps() {
  npm run install:all
}

needs_frontend_build() {
  [[ "${SPOTIQUEUE_FORCE_BUILD:-}" == "1" ]] && return 0
  local pkg
  for pkg in "${FRONTENDS[@]}"; do
    [[ -f "$ROOT/$pkg/build/index.html" ]] || return 0
  done
  local changed
  changed="$(git diff --name-only "$OLD_REV" HEAD)"
  grep -qE '^(client|admin|auth|shared)/|^scripts/build-production\.mjs$' <<<"$changed"
}

clean_staging() {
  local pkg
  for pkg in "${FRONTENDS[@]}"; do rm -rf "$ROOT/$pkg/$STAGING"; done
}

swap_builds() {
  local pkg dir
  for pkg in "${FRONTENDS[@]}"; do
    dir="$ROOT/$pkg"
    [[ -d "$dir/$STAGING" ]] || continue
    rm -rf "$dir/build.prev"
    [[ -d "$dir/build" ]] && mv "$dir/build" "$dir/build.prev"
    mv "$dir/$STAGING" "$dir/build"
    SWAPPED=1
  done
}

restore_builds() {
  local pkg dir
  [[ "$SWAPPED" -eq 1 ]] || return 0
  for pkg in "${FRONTENDS[@]}"; do
    dir="$ROOT/$pkg"
    if [[ -d "$dir/build.prev" ]]; then
      rm -rf "$dir/build"
      mv "$dir/build.prev" "$dir/build"
    fi
  done
}

FAILURE=""
fail() {
  FAILURE="$1"
  echo "$1" >&2
  exit 1
}

on_exit() {
  local code=$?
  trap - EXIT
  [[ "$PHASE" == "done" ]] && return 0
  set +e
  local message="${FAILURE:-The update failed. Check .deploy/update.log on the host.}"
  clean_staging
  if [[ -n "$OLD_REV" && ( "$(git rev-parse HEAD)" != "$OLD_REV" || "$PHASE" == "cutover" ) ]]; then
    echo "==> rolling back to ${OLD_REV:0:7}" >&2
    restore_builds
    if [[ -n "$OLD_BRANCH" ]]; then
      git checkout --quiet -B "$OLD_BRANCH" "$OLD_REV"
    else
      git checkout --quiet --detach "$OLD_REV"
    fi
    [[ "$INSTALLED" -eq 1 ]] && install_deps
    if [[ "$PHASE" == "cutover" ]]; then
      rm -f "$MAINTENANCE_FLAG"
      run_systemctl restart "$UNIT"
    fi
    message="${message} SpotiQueue went back to the previous version."
  fi
  [[ "$PHASE" == "cutover" ]] && rm -f "$MAINTENANCE_FLAG"
  write_state failed "$message"
  exit "${code:-1}"
}

main "$@"
exit $?
