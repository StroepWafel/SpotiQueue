# Deployment Guide

SpotiQueue runs as one Node.js process backed by PostgreSQL. The account app, guest queues and queue admin all share one origin and one port.

| URL | Page |
|-----|------|
| `{PUBLIC_ORIGIN}/account/` | Host account |
| `{PUBLIC_ORIGIN}/{slug}` | Guest queue |
| `{PUBLIC_ORIGIN}/{slug}/bigscreen` | Full-screen display |
| `{PUBLIC_ORIGIN}/{slug}/songs` | Shared song lists |
| `{PUBLIC_ORIGIN}/{slug}/admin` | Queue admin |

## Prerequisites

- A Linux server. The commands below assume Ubuntu 22.04 or later.
- Node.js 20 or later and PostgreSQL 16 or later, or Docker with Compose
- A domain with HTTPS. Spotify only accepts HTTPS redirect URIs outside of `127.0.0.1`.
- Root or sudo access

## Environment

Copy `env.example` to `.env`. These values are required:

| Variable | Purpose |
|----------|---------|
| `DATABASE_URL` | PostgreSQL connection string |
| `SESSION_SECRET` | Signs session cookies. Use a long random value. |
| `ENCRYPTION_KEY` | Encrypts stored secrets. At least 32 characters. Keep it stable. |
| `PUBLIC_ORIGIN` | The exact origin visitors use, such as `https://queue.example.com` |
| `PORT` | Port the server listens on. Use `3000`. |
| `NODE_ENV` | Set to `production` so the server serves the built pages. |

Generate secrets with `openssl rand -hex 32`.

Spotify, Google, GitHub, Discord and SMTP credentials are entered in **System settings** after the first start. `env.example` lists the optional environment fallbacks.

## Docker Compose

The included `docker-compose.yml` starts PostgreSQL and SpotiQueue together.

```bash
git clone https://github.com/StroepWafel/SpotiQueue
cd SpotiQueue
cp env.example .env
# Set SESSION_SECRET, ENCRYPTION_KEY and PUBLIC_ORIGIN in .env
docker compose up -d --build
```

Compose passes `.env` into the container and supplies its own `DATABASE_URL` for the bundled database. It refuses to start without `SESSION_SECRET` and `ENCRYPTION_KEY`. `PORT` sets the host port.

PostgreSQL is only reachable inside the Compose network. Set `POSTGRES_PASSWORD` in `.env` before the first start to choose its password. The container runs as the unprivileged `node` user and has a health check on `/api/health`.

## Direct Node.js install

### 1. Install Node.js and PostgreSQL

```bash
sudo apt update
curl -fsSL https://deb.nodesource.com/setup_22.x | sudo -E bash -
sudo apt-get install -y nodejs postgresql git curl
```

Create the database:

```bash
sudo -u postgres psql -c "CREATE USER spotiqueue WITH PASSWORD 'choose-a-password';"
sudo -u postgres createdb -O spotiqueue spotiqueue
```

### 2. Clone, configure and build

```bash
git clone https://github.com/StroepWafel/SpotiQueue
cd SpotiQueue
cp env.example .env
nano .env
npm run install:all
npm run build
```

A production `.env` looks like this:

```env
DATABASE_URL=postgresql://spotiqueue:choose-a-password@localhost:5432/spotiqueue
SESSION_SECRET=<long random value>
ENCRYPTION_KEY=<another long random value>
PUBLIC_ORIGIN=https://queue.example.com
PORT=3000
NODE_ENV=production
```

### 3. Run as a service

Database migrations run automatically when the server starts.

#### systemd

```bash
sudo bash scripts/deploy/install-systemd.sh
sudo journalctl -u spotiqueue -f
```

This installs `spotiqueue.service` and the `spotiqueue-update.service` unit that the Updates page uses. Both run as the owner of the checkout. Set `SPOTIQUEUE_APP_USER` or `SPOTIQUEUE_SYSTEMD_UNIT` to change the user or the unit name. The installer also adds a sudo rule that lets that user restart the service and start updates.

#### PM2

PM2 works, but the in-app updater needs systemd.

```bash
sudo npm install -g pm2
NODE_ENV=production pm2 start server/index.oss.js --name spotiqueue
pm2 save
pm2 startup
```

Check that the server responds:

```bash
curl http://localhost:3000/api/health
```

## Reverse proxy and HTTPS

Proxy the whole domain to port 3000. Every page and API is served by the same process.

```bash
sudo apt install -y nginx certbot python3-certbot-nginx
```

Create `/etc/nginx/sites-available/spotiqueue`:

```nginx
server {
    listen 80;
    server_name queue.example.com;

    location / {
        proxy_pass http://127.0.0.1:3000;
        proxy_http_version 1.1;
        proxy_set_header Host $host;
        proxy_set_header X-Real-IP $remote_addr;
        proxy_set_header X-Forwarded-For $proxy_add_x_forwarded_for;
        proxy_set_header X-Forwarded-Proto $scheme;
    }
}
```

```bash
sudo ln -s /etc/nginx/sites-available/spotiqueue /etc/nginx/sites-enabled/
sudo nginx -t
sudo systemctl reload nginx
sudo certbot --nginx -d queue.example.com
```

Set `PUBLIC_ORIGIN=https://queue.example.com` and restart SpotiQueue.

[CLOUDFLARE_TUNNEL.md](CLOUDFLARE_TUNNEL.md) covers Cloudflare Tunnel as an alternative.

### Firewall

```bash
sudo ufw allow OpenSSH
sudo ufw allow 'Nginx Full'
sudo ufw enable
```

Keep ports 3000 and 5432 closed to the internet.

## First sign-in

1. Open `{PUBLIC_ORIGIN}/account/` and create the admin account. To create it during the first start instead, set `PLATFORM_ADMIN_EMAIL` and `PLATFORM_ADMIN_PASSWORD` beforehand and remove them afterwards.
2. Register these redirect URIs with the providers you use:

   | Provider | Redirect URI |
   |----------|--------------|
   | Spotify | `{PUBLIC_ORIGIN}/api/platform/account/spotify/callback` |
   | Google | `{PUBLIC_ORIGIN}/api/oauth/google/callback` |
   | GitHub | `{PUBLIC_ORIGIN}/api/oauth/github/callback` |
   | Discord | `{PUBLIC_ORIGIN}/api/oauth/discord/callback` |

   [docs/OAUTH.md](docs/OAUTH.md) lists the scopes for each provider.

3. Save the credentials in **System settings**, create a queue and connect Spotify.

## Backups

Back up PostgreSQL and keep a copy of `.env`. Stored secrets cannot be decrypted without the original `ENCRYPTION_KEY`.

```bash
bash scripts/backup-server.sh
SPOTIQUEUE_RESTORE_CONFIRM=1 bash scripts/restore-server.sh backups/2026-01-01_030000
```

Backups go to `backups/` or `SPOTIQUEUE_BACKUP_DIR` and are kept for `SPOTIQUEUE_BACKUP_KEEP_DAYS` days (default 30). A restore stops the service, replaces the database contents, applies pending migrations and starts the service again. Run the backup from cron for a schedule.

With Docker Compose:

```bash
docker compose exec -T postgres pg_dump -U spotiqueue -Fc spotiqueue > spotiqueue-$(date +%F).dump
```

## Updating

With systemd, use the Updates page at `{PUBLIC_ORIGIN}/account/updates` or run:

```bash
npm run update:prod            # latest release
npm run update:prod -- main    # newest commit on main
```

The update backs up the database, builds in the background, switches over in a short maintenance window and rolls back if the new version does not start. [oss-migration/UPDATING.md](oss-migration/UPDATING.md) covers auto-updates, webhooks and the other options.

With PM2 or another process manager, the Updates page shows the command for the next release. For example:

```bash
git fetch origin --tags
git checkout --detach refs/tags/vX.Y.Z
npm run install:all
npm run build
pm2 restart spotiqueue
```

With Docker Compose, run `git pull && docker compose up -d --build`.

## Checklist

- [ ] `SESSION_SECRET` and `ENCRYPTION_KEY` are unique random values
- [ ] `PUBLIC_ORIGIN` matches the public HTTPS address
- [ ] `NODE_ENV=production`
- [ ] Admin account created and 2FA enabled
- [ ] Redirect URIs registered with each provider
- [ ] PostgreSQL is not exposed publicly
- [ ] Backups are scheduled

## GitHub Pages demo

A static demo (guest + admin UI, no backend) deploys automatically on push to `main` via [`.github/workflows/deploy-demo.yml`](.github/workflows/deploy-demo.yml).

**Setup (one-time):** In the GitHub repo, go to Settings → Pages → Build and deployment → Source: **GitHub Actions**.

**URLs after deploy:**
- Guest app: `https://<username>.github.io/SpotiQueue/`
- Admin panel: `https://<username>.github.io/SpotiQueue/admin/`

The demo uses sample songs and keeps changes in the browser (`localStorage`). The admin panel opens without signing in. Reset demo in the banner restores the sample queue.

**Build locally:**

```bash
npm run install:all
npm run build:demo
npm run preview:demo
# Open http://127.0.0.1:3000/SpotiQueue/  (not the server root; assets use the /SpotiQueue/ base path)
```

To serve at the site root instead, use the local base-path build:

```bash
npm run build:demo:local
npm run preview:demo
# Open http://127.0.0.1:3000/
```

**Dev with demo mocks:**

```bash
npm run dev:demo   # guest at http://localhost:3000/SpotiQueue/ and admin at http://localhost:3000/SpotiQueue/admin/
```

## Tests

```bash
npm test
TEST_DATABASE_URL=postgresql://spotiqueue:password@localhost:5432/spotiqueue npm test
```

`TEST_DATABASE_URL` adds the PostgreSQL integration tests. The user must be allowed to create databases. CI runs these tests, the production and demo builds, and the smoke checks in `scripts/smoke/` against a throwaway database.

## Troubleshooting

### The server will not start

```bash
bash scripts/logs-errors-recent.sh
sudo journalctl -u spotiqueue -n 50   # or pm2 logs spotiqueue, or docker compose logs spotify-queue
sudo ss -tulpn | grep 3000
```

Check that `DATABASE_URL` is reachable and that `SESSION_SECRET` and `ENCRYPTION_KEY` are set.

### Pages are missing or blank

Run `npm run build` and start the server with `NODE_ENV=production`.

### Sign-in or OAuth redirects go to the wrong address

Make `PUBLIC_ORIGIN` match the address in the browser exactly, including the scheme and any port.

### Build errors

```bash
rm -rf node_modules client/node_modules admin/node_modules auth/node_modules client/build admin/build auth/build
npm run install:all
npm run build
```
