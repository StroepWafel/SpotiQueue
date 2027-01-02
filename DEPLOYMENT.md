# Deployment Guide

SpotiQueue runs as one Node.js process backed by PostgreSQL. The account app, guest queues and queue admin all share one origin and one port.

| URL | Page |
|-----|------|
| `{PUBLIC_ORIGIN}/account/` | Host account |
| `{PUBLIC_ORIGIN}/{slug}` | Guest queue |
| `{PUBLIC_ORIGIN}/{slug}/display` | Full-screen display |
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

Compose reads `SESSION_SECRET`, `ENCRYPTION_KEY` and `PUBLIC_ORIGIN` from `.env` and supplies its own `DATABASE_URL` for the bundled database. Without those secrets it falls back to development placeholders, so always set your own.

The default Compose file publishes PostgreSQL on port 5432 with a fixed password. On a public server, remove that `ports` entry and change the database password in both services.

## Direct Node.js install

### 1. Install Node.js and PostgreSQL

```bash
sudo apt update
curl -fsSL https://deb.nodesource.com/setup_22.x | sudo -E bash -
sudo apt-get install -y nodejs postgresql git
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

Create `/etc/systemd/system/spotiqueue.service`:

```ini
[Unit]
Description=SpotiQueue
After=network.target postgresql.service

[Service]
Type=simple
User=your-username
WorkingDirectory=/path/to/SpotiQueue
Environment=NODE_ENV=production
ExecStart=/usr/bin/node server/index.oss.js
Restart=always
RestartSec=10

[Install]
WantedBy=multi-user.target
```

```bash
sudo systemctl daemon-reload
sudo systemctl enable --now spotiqueue
sudo journalctl -u spotiqueue -f
```

#### PM2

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

3. Save the credentials in **System settings**, create a queue and connect Spotify.

## Backups

Back up PostgreSQL and keep a copy of `.env`. Stored secrets cannot be decrypted without the original `ENCRYPTION_KEY`.

```bash
pg_dump "$DATABASE_URL" -Fc -f spotiqueue-$(date +%F).dump
```

With Docker Compose:

```bash
docker compose exec -T postgres pg_dump -U spotiqueue -Fc spotiqueue > spotiqueue-$(date +%F).dump
```

## Updating

```bash
git pull
npm run install:all
npm run build
sudo systemctl restart spotiqueue   # or pm2 restart spotiqueue
```

With Docker Compose, run `git pull` and then `docker compose up -d --build`. See [oss-migration/UPDATING.md](oss-migration/UPDATING.md) for release checks and optional automated updates.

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

All demo state is stored in the browser (`localStorage`). Admin password is **demo** (no real secrets are stored or exposed).

**Build locally:**

```bash
npm run install:all
npm run build:demo
npm run preview:demo
# Open http://127.0.0.1:3000/SpotiQueue/  (not the server root; assets use the /SpotiQueue/ base path)
```

To serve at the site root instead (e.g. `npx serve demo-dist`), use the local base-path build:

```bash
npm run build:demo:local
npx serve demo-dist
# Open http://127.0.0.1:3000/
```

**Dev with demo mocks:**

```bash
cd client && npm run dev:demo   # port 3000
cd admin && npm run dev:demo    # port 3002
```

## Troubleshooting

### The server will not start

```bash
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
