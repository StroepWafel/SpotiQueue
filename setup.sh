#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$0")"

echo "SpotiQueue setup"
echo ""

if [ ! -f .env ]; then
  cp env.example .env
  chmod 600 .env
  if command -v openssl >/dev/null 2>&1; then
    sed -i.bak \
      -e "s/^SESSION_SECRET=$/SESSION_SECRET=$(openssl rand -hex 32)/" \
      -e "s/^ENCRYPTION_KEY=$/ENCRYPTION_KEY=$(openssl rand -hex 32)/" .env
    rm -f .env.bak
    echo "Created .env with new SESSION_SECRET and ENCRYPTION_KEY values."
  else
    echo "Created .env. Set SESSION_SECRET and ENCRYPTION_KEY."
  fi
else
  echo ".env already exists."
fi

echo ""
echo "Installing dependencies..."
npm run install:all

echo ""
echo "Setup complete. Next steps:"
echo "1. Edit .env and set DATABASE_URL and PUBLIC_ORIGIN"
echo "2. Run 'npm run dev' for development"
echo "3. Or run 'docker compose up -d --build' for production"
echo "4. Open /account/ to create your admin account"
