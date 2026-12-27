# Quick Start Guide

If SpotiQueue saves you a party, consider [supporting the project on GitHub Sponsors](https://github.com/sponsors/stroepwafel) (optional).

**OSS path layout** (single origin in production):

- `/account` — host dashboard and settings
- `/<QueueID>` — guest queue
- `/<QueueID>/admin` — instance admin

Per-queue donate links: instance admin **Support the project**, or set `DONATION_URL` in `.env` as a default when the queue has no URL configured.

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

This starts:
- Public API on port 5000 (proxied from public UI)
- Admin API on port 3001 (proxied from admin UI)
- Public guest UI (Vite) on port 3000
- Admin panel (Vite) on port 3002


**Production (Docker):**
```bash
docker-compose up -d
```

Access:
- Public: http://localhost:3000
- Display mode (party view): http://localhost:3000/display
- Admin: http://localhost:3002 (dev) or http://localhost:3001 (prod, password: `admin`)

## First Use

1. Open the public UI (http://localhost:3000)
2. Click "Connect Spotify Account" if you haven't already
   - Authorize the app on Spotify
   - The refresh token will be automatically saved
   - Restart the server after connecting
3. Start Spotify on any device (phone, computer, etc.)
4. Play a song to activate a device
5. Search and queue a song
6. Check admin panel (http://localhost:3002 in dev, http://localhost:3001 in production) to see devices and manage settings

## Common Issues

**"No active device found"**
→ Make sure Spotify is playing on at least one device

**"Failed to authenticate"**
→ Check your Client ID, Secret, and Refresh Token in `.env`

**Admin panel won't load**
→ Default password is `admin`
→ Development: http://localhost:3002
→ Production: http://localhost:3001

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
PORT=5000
# Optional default donate link (overridden per queue in admin)
DONATION_URL=https://github.com/sponsors/stroepwafel
```

`ENCRYPTION_KEY` encrypts BYOK Spotify secrets at rest. `ALLOW_INSECURE_DEV=1` allows local HTTP cookies.

### Run

```bash
npm run install:all
npm run dev
```

| App | Dev URL |
|-----|---------|
| Account (login, dashboard) | http://localhost:3003/account/ |
| Guest queue | http://localhost:3000/{your-queue-id} |
| Instance admin | http://localhost:3002/{your-queue-id}/admin |
| API | http://localhost:5000 |

1. Open the account app and create the first user (bootstrap) or register.
2. Add Spotify app credentials under Account → Settings.
3. Create a queue with a URL id (for example `party`).
4. Connect Spotify for that queue from the dashboard.
5. Open guest at `http://localhost:3000/party` and admin at `http://localhost:3002/party/admin`.

Password reset without SMTP: use Forgot password; the server logs a six-digit code (2 minute TTL).

Production-style single port: `npm run build && npm start` serves `/account`, `/{id}`, and `/{id}/admin` on `PORT` (default 3000 in Docker).

## Next Steps

- Change admin password in admin panel → Configuration
- Adjust cooldown duration (default: 5 minutes)
- Add banned tracks to prevent troll songs
- Enable song voting, prequeue, or guest OAuth in Configuration
- Use /display for full-screen party view

