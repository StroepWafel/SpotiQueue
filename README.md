<img width="1920" height="960" alt="Main" src="https://github.com/user-attachments/assets/0baf3ff7-c8c8-4bc6-bd3e-55139b7ecb24" />

# A Spotify Queue App

A self-hosted web application that lets guests queue Spotify tracks to your Spotify account during events, with anti-spam controls, a live Now Playing display, and an admin interface for each queue.

## Demo

A page demonstrating the UI can be found here:
https://stroepwafel.github.io/SpotiQueue/

## Disclaimer

Artificial Intelligence (AI) assisted in commenting and cleaning the code and in the creation of all documentation. While I am against AIs replacing humans I think that this is a valid use of AI as a tool

## Features

- **Multiple queues**: One install hosts any number of queues, each with its own URL, settings and Spotify connection
- **Guest interface**: Mobile-friendly page for queueing songs, with dark mode and queue themes
- **Spotify search and URL input**: Search for tracks or paste a Spotify track URL
- **Live Now Playing**: Auto-updating display with progress and synced lyrics
- **Bigscreen** (`/{slug}/bigscreen`): Full-screen party view with now playing, lyrics, up next and a QR code
- **Local queue**: Songs wait in SpotiQueue and go to Spotify shortly before they play, so guests can undo and hosts can reorder or remove them
- **Song voting**: Optional up and down voting on queued tracks, with vote bump to move popular songs up
- **Prequeue**: Optional approval before tracks reach Spotify
- **Song rules**: A whitelist and a blacklist with playlist and album sync and guest song requests
- **Guest sign-in**: Optional Google, GitHub or Discord sign-in, and an invite-only allowlist with access requests
- **Anti-spam**: Device fingerprinting, cooldowns, banned tracks and explicit content filtering
- **Queue admin**: Live queue control, devices, configuration and statistics for each queue
- **Host account**: One admin account with optional 2FA, security keys and session management

## How it fits together

One Node.js server (`server/index.oss.js`) serves every page and API on a single origin and stores data in PostgreSQL.

| URL | Page |
|-----|------|
| `/account/` | Host sign-in, dashboard, settings and updates |
| `/{slug}` | Guest queue |
| `/{slug}/bigscreen` | Full-screen display |
| `/{slug}/admin` | Admin for that queue |

`{slug}` is the queue id you choose when you create a queue. Route maps are in [docs/ACCESS_FLOWS.md](docs/ACCESS_FLOWS.md) and [docs/API.md](docs/API.md). OAuth redirect URIs are in [docs/OAUTH.md](docs/OAUTH.md).

The frontends are React apps built with Vite and Tailwind: `auth/` for the account, `client/` for guests and `admin/` for queue admin.

## Prerequisites

- Node.js 20 or later, or Docker
- PostgreSQL 16 or later
- A Spotify Developer account
- A Spotify Premium account, which Spotify requires for queue control

## Quick start

```bash
git clone https://github.com/StroepWafel/SpotiQueue
cd SpotiQueue
cp env.example .env
```

Start PostgreSQL. Docker can run a local database:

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

`PUBLIC_ORIGIN` must be the exact address you open in the browser. Keep `ENCRYPTION_KEY` stable, because it encrypts the secrets stored in the database.

Run it:

```bash
npm run install:all
npm run dev
```

`npm run dev` serves everything on `PORT` (3000 by default). Database migrations run automatically on start.

For a production build:

```bash
npm run build
NODE_ENV=production npm start
```

See [DEPLOYMENT.md](DEPLOYMENT.md) for Docker Compose, systemd, PM2 and HTTPS, and [QUICKSTART.md](QUICKSTART.md) for a shorter walkthrough.

## First use

1. Open `http://localhost:3000/account/` and create the admin account. Each install has one admin account.
2. Add your Spotify app credentials in **System settings > Spotify**.
3. Create a queue from the dashboard.
4. Connect Spotify for that queue.
5. Start playing something in Spotify, then open `/{slug}` to queue a song.

## Spotify setup

1. Create an app in the [Spotify Developer Dashboard](https://developer.spotify.com/dashboard).
2. Open **System settings > Spotify** and copy the redirect URI shown there into the app's Redirect URIs. It looks like `https://your-domain.com/api/platform/account/spotify/callback`.
3. Paste the app's Client ID and Client Secret on the same page and save.
4. Connect each queue with **Connect Spotify** on the dashboard or in the queue admin's **Spotify** tab.

The connection is stored encrypted in PostgreSQL and works immediately. Tokens refresh automatically.

Spotify requires HTTPS for redirect URIs except on the loopback address `127.0.0.1`. For local use the redirect URI is `http://127.0.0.1:3000/api/platform/account/spotify/callback`. Use an HTTPS domain when you host SpotiQueue for others.

If `PUBLIC_ORIGIN` is a plain HTTP network address such as `http://192.168.0.195:3000`, SpotiQueue still uses the `127.0.0.1` redirect URI because Spotify rejects the network address. To connect from another device, open the queue admin's **Spotify** tab, approve access in the Spotify tab it opens, and paste the `127.0.0.1` address that tab lands on back into SpotiQueue. For a direct connection, use an HTTPS domain or a tunnel and set `PUBLIC_ORIGIN` to that address.

Until a queue is connected, the guest page tells visitors the queue is not ready.

## Optional Google, GitHub and Discord sign-in

Open **System settings > OAuth apps**. Each provider has one redirect URI that serves every queue. You can override it in the same settings.

| Provider | Where to create it | Redirect URI |
|----------|--------------------|--------------|
| Google | [Google Cloud credentials](https://console.cloud.google.com/apis/credentials) | `{PUBLIC_ORIGIN}/api/oauth/google/callback` |
| GitHub | [GitHub developer settings](https://github.com/settings/developers) | `{PUBLIC_ORIGIN}/api/oauth/github/callback` |
| Discord | [Discord developer portal](https://discord.com/developers/applications) | `{PUBLIC_ORIGIN}/api/oauth/discord/callback` |

Save the Client ID and secret, then set the provider to **Required** or **One of** under **Configuration > Guests** in that queue's admin. To sign in as admin with Google or GitHub, link your own account in **System settings > Linked services**.

## Configuration

Install-wide settings live in **System settings**:

- **Spotify**: Spotify app credentials
- **Linked services**: Google and GitHub sign-in for the admin account
- **Security**: Password, authenticator app and security keys
- **Sessions**: Signed-in devices
- **OAuth apps**: Google, GitHub and Discord
- **Email**: SMTP for password reset emails
- **Host**: Log level, remembered device lifetime and Spotify redirect URI override
- **Accessibility**: Theme and compact spacing

Queue settings live in `/{slug}/admin`:

- **Spotify**: Connect or disconnect the Spotify account for this queue
- **Live queue**: Skip tracks, pause playback and clear the queue
- **QR Code**: A scannable link to the guest page
- **Prequeue**: Approve or decline requests
- **Devices**: Block devices and reset cooldowns
- **Whitelist**: Invite-only access for approved guests
- **Song rules**: Manage the whitelist, the blacklist and guest song requests
- **Theme**: A built-in or custom theme for each queue's guest page, songs page and bigscreen
- **Configuration**: Queue name and URL, cooldowns, voting, guest sign-in, filtering and display options
- **Statistics**: Queue attempts, guest activity, top tracks, votes and queue depth over 24 hours, 7 days or 30 days
- **Danger zone**: Reset settings, clear guest data or delete the queue

## Usage

### For guests

1. Open `/{slug}` or scan the QR code.
2. Sign in if the host requires it.
3. Search for a song or paste a Spotify track URL and queue it. Use **Undo** to take back a recent song.
4. Wait for the cooldown before queueing another song.

### For hosts

Open `/{slug}/admin` or choose **Manage queue** on the dashboard. Queue admin uses your account session.

## Security notes

- Create the admin account right after the first start. Passwords are stored as bcrypt hashes.
- Sessions use a cookie signed with `SESSION_SECRET`. Serve SpotiQueue over HTTPS so the cookie is marked `Secure`.
- Turn on 2FA or a security key in **System settings > Security**.
- Device fingerprinting relies on a cookie, so clearing cookies resets it. Require guest sign-in for stricter limits.

## Troubleshooting

### Nothing is playing on Spotify

Start playback in Spotify on a phone, computer or speaker.

### The guest page says the queue is not ready

Check the credentials in **System settings > Spotify** and reconnect Spotify from the queue admin's **Spotify** tab.

### Forgot the admin password

Use **Forgot password** on `/account/login`. Without SMTP, the server log prints a six-digit reset code that is valid for 2 minutes.

### Queue admin will not open

Sign in with the account that owns the queue, and make sure `PUBLIC_ORIGIN` matches the address in your browser.

### Explicit songs are not allowed

Explicit filtering is on in that queue's **Configuration** tab.

See [TROUBLESHOOTING.md](TROUBLESHOOTING.md) for more.

## Updates

**Account > Updates** checks for new releases. See [oss-migration/UPDATING.md](oss-migration/UPDATING.md).

## License

MIT

## Support

For issues or questions, please open an issue on GitHub.


## Gallery

Queue Page:

<img width="773" height="714" alt="Queue Page" src="github-assets/Queue Page.png" />

Queue Page Search:

<img width="764" height="1268" alt="Queue Page Search" src="github-assets/Queue Page Search.png" />

Queue Page Queue Disabled:

<img width="773" height="714" alt="Queue Page Queue Disabled" src="github-assets/Queue Page Queue Disabled.png" />

Big Picture Mode:

<img width="1920" height="960" alt="Big Picture Mode" src="github-assets/Big Picture Mode.png" />

Admin Device View:

<img width="1097" height="399" alt="Admin Device View" src="github-assets/Admin Device View.png" />

Configuration Page:

<img width="1108" height="1278" alt="Configuration Page" src="github-assets/Configuration Page.png" />

Statistics Page:

<img width="1107" height="624" alt="Statistics Page" src="github-assets/Statistics Page.png" />
