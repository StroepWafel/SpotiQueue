# Quick Start Guide

## Prerequisites

- Node.js 20 or later
- PostgreSQL 16 or later, or Docker
- A Spotify Premium account and a Spotify Developer account

## 1. Install and configure

```bash
git clone https://github.com/StroepWafel/SpotiQueue
cd SpotiQueue
npm run install:all
cp env.example .env
```

`./setup.sh` and `setup.bat` do the same install and copy step.

Start a local database if you need one:

```bash
docker run -d --name spotiqueue-db -p 127.0.0.1:5432:5432 -e POSTGRES_USER=spotiqueue -e POSTGRES_PASSWORD=spotiqueue -e POSTGRES_DB=spotiqueue postgres:16-alpine
```

Fill in `.env`:

```env
DATABASE_URL=postgresql://spotiqueue:spotiqueue@localhost:5432/spotiqueue
SESSION_SECRET=<long random value>
ENCRYPTION_KEY=<another random value of at least 32 characters>
PUBLIC_ORIGIN=http://localhost:3000
PORT=3000
```

`PUBLIC_ORIGIN` must match the origin you use in the browser.

## 2. Run

```bash
npm run dev
```

| Page | URL |
|------|-----|
| Account | http://localhost:3000/account/ |
| Guest queue | http://localhost:3000/{slug} |
| Bigscreen | http://localhost:3000/{slug}/bigscreen |
| Queue admin | http://localhost:3000/{slug}/admin |
| Health | http://localhost:3000/api/health |

For a production-style run, use `npm run build && NODE_ENV=production npm start`, or `docker compose up -d --build`.

## 3. First use

1. Open http://localhost:3000/account/ and create your admin account. Each install has one admin account.
2. Create a Spotify app at https://developer.spotify.com/dashboard.
3. Open **System settings > Spotify**, add the redirect URI shown there to your Spotify app, and save the Client ID and Client Secret. Locally the URI is `http://127.0.0.1:3000/api/platform/account/spotify/callback`.
4. Create a queue with an id such as `party`.
5. Connect Spotify for that queue.
6. Start playing something in Spotify and open http://localhost:3000/party.

## Common issues

**Nothing is playing on Spotify**
Start playback on a phone, computer or speaker.

**The queue is not ready yet**
Check **System settings > Spotify** and connect Spotify for the queue.

**Forgot password**
Use Forgot password on the sign-in page. Without SMTP, the server log prints a six-digit reset code valid for 2 minutes.

## Optional Google, GitHub and Discord sign-in

Add the apps in **System settings > OAuth apps**, using the redirect URIs shown there, then enable them for guests in the queue admin under **Configuration > Guests**. To sign in to your own account with Google or GitHub, link it in **System settings > Linked services**. See [docs/OAUTH.md](docs/OAUTH.md).

## Next steps

- Turn on 2FA in **System settings > Security**
- Adjust the cooldown in the queue admin's **Configuration > Limits** section
- Ban unwanted tracks in **Song rules**
- Try song voting or prequeue
- Open `/{slug}/bigscreen` for a full-screen party view
- Read [DEPLOYMENT.md](DEPLOYMENT.md) before hosting for others
