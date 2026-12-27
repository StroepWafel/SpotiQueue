# Updating a self-hosted SpotiQueue OSS deploy

SpotiQueue compares your running build to [GitHub releases](https://github.com/stroepwafel/spotiqueue/releases). The host account UI shows anything newer than the release tag you last acknowledged.

## Manual update (recommended default)

1. Back up Postgres (`pg_dump`) and your `.env`.
2. Pull the tag or branch you run in production:

   ```bash
   git fetch origin
   git checkout vX.Y.Z   # or your tracking branch
   ```

3. Install dependencies and rebuild frontends:

   ```bash
   npm run install:all
   npm run build
   ```

4. Run database migrations on next server start (`npm start` applies pending SQL in `server/db/migrations/`).
5. Restart the Node process (Compose service, systemd unit, or your process manager).
6. Sign in at `/account`, open **Updates**, and acknowledge the release you deployed.

## Optional UI-triggered update

Set an update script on the host and enable the UI toggle (account **Updates** or env `OSS_UI_UPDATE_ENABLED=true`):

```bash
export OSS_UPDATE_SCRIPT=/opt/spotiqueue/scripts/oss-update.sh
```

The script should pull, install, build, and restart using your operator workflow. The server runs it detached when you click **Run update script** in the account UI.

## Optional track `main` + webhook

For lab hosts only:

- `OSS_TRACK_MAIN_ENABLED=true` (or enable in account update settings)
- `OSS_AUTO_UPDATE_ENABLED=true` to run the update script on matching GitHub `push` events
- A webhook secret (required), set in account **Updates** or `OSS_UPDATE_WEBHOOK_SECRET`, and a GitHub webhook pointing to:

  `POST https://<your-host>/api/platform/releases/github-webhook`

## Development: fake a newer release

Set mock release JSON so the account UI shows pending updates without calling GitHub:

```bash
export OSS_RELEASE_MOCK_JSON='[{"tag_name":"v99.0.0","name":"Dev preview","body":"Checkpoint release","published_at":"2026-01-01T00:00:00Z","html_url":"https://example.com"}]'
```

Clear the variable to return to live GitHub checks.