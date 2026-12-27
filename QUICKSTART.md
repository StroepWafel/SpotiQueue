# Quick Start Guide

**OSS path layout** (single origin in production):

- `/account` — host dashboard and settings
- `/<QueueID>` — guest queue
- `/<QueueID>/admin` — instance admin

## Prerequisites

- Node.js 18+ installed
- Spotify Premium account
- Spotify Developer account

## 5-Minute Setup

### 1. Get Spotify Credentials (2 minutes)

1. Go to https://developer.spotify.com/dashboard
2. Create a new app
3. Copy your Client ID and Client Secret
4. Add redirect URI: `http://127.0.0.1:5000/api/auth/callback`
   - Spotify no longer allows "localhost" - you must use `127.0.0.1`
5. Add these to your `.env` file:
   ```
   SPOTIFY_CLIENT_ID=your_client_id
   SPOTIFY_CLIENT_SECRET=your_client_secret
   ```

The refresh token will be auto-fetched when you click "Connect Spotify Account" in the app.

### 2. Install and Configure

**Windows:**
```bash
setup.bat
```

**Mac/Linux:**
```bash
chmod +x setup.sh
./setup.sh
```

Then edit `.env` and add your credentials.

### 3. Run

**Development:**
```bash
npm run dev
```

This starts one process on **`PORT`** (default **3000**): API, account UI, guest client, and instance admin — same path layout as production (`/account/`, `/{slug}`, `/{slug}/admin`).

Set `PUBLIC_ORIGIN=http://localhost:3000` in `.env` so redirects and OAuth match that origin.

Optional four-port flow (legacy): `npm run dev:split`.

**Production (Docker):**
```bash
docker-compose up -d
```

Access (replace `{origin}` with your `PUBLIC_ORIGIN`, e.g. http://localhost:3000):
- Guest queue: `{origin}/{slug}`
- Display: `{origin}/{slug}/display`
- Instance admin: `{origin}/{slug}/admin`
- Account: `{origin}/account/`

## First Use

1. Open the guest UI at `{origin}/{slug}` (after creating a queue in Account)
2. Click "Connect Spotify Account" if you haven't already
   - Authorize the app on Spotify
   - The refresh token will be automatically saved
   - Restart the server after connecting
3. Start Spotify on any device (phone, computer, etc.)
4. Play a song to activate a device
5. Search and queue a song
6. Check instance admin at `{origin}/{slug}/admin` to see devices and manage settings

## Common Issues

**"No active device found"**
→ Make sure Spotify is playing on at least one device

**"Failed to authenticate"**
→ Check your Client ID, Secret, and Refresh Token in `.env`

**Admin panel won't load**
→ Open `{origin}/{slug}/admin` on the same host as the API (not a separate Vite port in default dev)

## Optional: GitHub / Google OAuth

To require guests to sign in before queueing:
1. Add `GITHUB_CLIENT_ID`, `GITHUB_CLIENT_SECRET` (and/or `GOOGLE_*`) to `.env`
2. Enable in admin → Configuration → Guest Authentication

See README for OAuth app setup details.

## Multi-instance OSS (Postgres, `saas-to-oss-migration` branch)

This path layout replaces the legacy SQLite single-queue dev server.

### Prerequisites

- Node.js 20+
- PostgreSQL 16+ (or `docker compose up -d postgres` from this repo)

### Environment

Create `.env` in the repo root:

```env
DATABASE_URL=postgresql://spotiqueue:spotiqueue@localhost:5432/spotiqueue
SESSION_SECRET=change-me-to-at-least-32-random-characters
ENCRYPTION_KEY=change-me-to-at-least-32-random-characters!!
ALLOW_INSECURE_DEV=1
PUBLIC_ORIGIN=http://localhost:3000
PORT=3000
```

`PUBLIC_ORIGIN` must match the origin you use in the browser (scheme, host, and port). `ENCRYPTION_KEY` encrypts BYOK Spotify secrets at rest. `ALLOW_INSECURE_DEV=1` allows local HTTP cookies.

### Run

```bash
npm run install:all
npm run dev
```

With `PUBLIC_ORIGIN=http://localhost:3000` and `npm run dev`:

| Surface | URL |
|---------|-----|
| Account (login, dashboard) | http://localhost:3000/account/ |
| Guest queue | http://localhost:3000/{your-queue-id} |
| Instance admin | http://localhost:3000/{your-queue-id}/admin |
| Platform API | http://localhost:3000/api/... |
| Instance API | http://localhost:3000/{your-queue-id}/api/... |
| Health | http://localhost:3000/api/health |

1. Open the account app and create your admin account. Each install has one admin account.
2. Add Spotify app credentials under Account → Settings → Spotify.
3. Create a queue with a URL id (for example `party`).
4. Connect Spotify for that queue from the dashboard.
5. Open guest at `http://localhost:3000/party` and admin at `http://localhost:3000/party/admin`.

Password reset without SMTP: use Forgot password; the server logs a six-digit code (2 minute TTL).

Production-style single port: `npm run build && NODE_ENV=production npm start` serves `/account`, `/{id}`, and `/{id}/admin` on `PORT` (default 3000 in Docker).

## Next Steps

- Turn on 2FA in Account → Settings → Security
- Adjust cooldown duration (default: 5 minutes)
- Add banned tracks to prevent troll songs
- Enable song voting, prequeue, or guest OAuth in Configuration
- Use /display for full-screen party view

