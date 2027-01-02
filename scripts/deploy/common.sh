# Shared helpers for the deploy scripts. Expects ROOT to be set.

# Load .env with dotenv's parser so values are never run as shell code.
load_env() {
  [[ -f "$ROOT/.env" ]] || return 0
  local line
  while IFS= read -r -d '' line; do
    local key="${line%%=*}"
    [[ "$key" =~ ^[A-Za-z_][A-Za-z0-9_]*$ ]] || continue
    if [[ -z "${!key+x}" ]]; then
      export "$key=${line#*=}"
    fi
  done < <(node -e '
    const fs = require("fs");
    const dotenv = require(process.argv[1] + "/node_modules/dotenv");
    const env = dotenv.parse(fs.readFileSync(process.argv[1] + "/.env"));
    for (const [k, v] of Object.entries(env)) process.stdout.write(`${k}=${v}\0`);
  ' "$ROOT")
}

run_systemctl() {
  if [[ "$(id -u)" -eq 0 ]]; then
    systemctl "$@"
  else
    sudo -n systemctl "$@"
  fi
}

service_active() {
  command -v systemctl >/dev/null 2>&1 && systemctl is-active --quiet "$1"
}
