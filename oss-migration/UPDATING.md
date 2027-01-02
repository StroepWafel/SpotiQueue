# Updating SpotiQueue

SpotiQueue checks [GitHub releases](https://github.com/stroepwafel/spotiqueue/releases) and shows new ones after you sign in. The Updates page at `/account/updates` lists every release and holds the update options.

The running version is the newest release contained in the commit this install runs. Set `OSS_APP_VERSION` to override it.

## Git checkout with systemd

Install the service and its update unit once:

```bash
sudo bash scripts/deploy/install-systemd.sh
```

After that, **Update to vX.Y.Z** on the Updates page installs the latest release. From the command line:

```bash
npm run update:prod            # latest release
npm run update:prod -- main    # newest commit on main
npm run update:prod -- v1.2.3  # a specific release
```

An update runs these steps:

1. Checks that the service is healthy and the checkout has no local changes.
2. Fetches from `origin` and checks out the release tag or `main`.
3. Installs dependencies and builds the frontends into `build.next` while the old version keeps serving.
4. Backs up the database with `scripts/backup-server.sh`.
5. Turns on maintenance mode, runs migrations and swaps in the new build.
6. Restarts the service and waits for `/api/health`.

If a step fails, the checkout and build go back to the previous version. Applied migrations stay in place. Restore the backup with `scripts/restore-server.sh` if you need the old data.

Updates started from the Updates page log to `.deploy/update.log`. The last result is in `.deploy/update-state.json`.

| Variable | Effect |
|----------|--------|
| `SPOTIQUEUE_SYSTEMD_UNIT` | Service name. Default `spotiqueue`. |
| `SPOTIQUEUE_FORCE_BUILD=1` | Rebuild even when nothing changed. |
| `SPOTIQUEUE_SKIP_BACKUP=1` | Skip the database backup. |
| `SPOTIQUEUE_MAINTENANCE_DRAIN_SEC` | Seconds to wait after maintenance mode starts. Default 3. |

## Update options

| Option | Environment default | Behavior |
|--------|---------------------|----------|
| Track main branch | `OSS_TRACK_MAIN_ENABLED` (off) | Installs the newest commit on `main` instead of the latest release. |
| Auto-update | `OSS_AUTO_UPDATE_ENABLED` (off) | Checks every hour and installs new updates. A failed update is not retried until a newer one appears. |

A choice saved on the Updates page takes precedence over the environment default. Installs that cannot update themselves only offer Track main branch.

### GitHub webhook

To follow `main` without waiting for the hourly check, turn on Track main branch and Auto-update, save a webhook secret, and add a GitHub webhook:

- Payload URL: `https://<your-host>/api/platform/releases/github-webhook`
- Content type: `application/json`
- Secret: the same secret
- Events: push

## Docker

Docker installs cannot update themselves. The image records the commit it was built from, so the Updates page can tell when `main` has moved on. It shows this command to run in the SpotiQueue folder:

```bash
git pull && docker compose up -d --build
```

## Other installs

The Updates page shows these steps for the next release. Back up the database and `.env`, then:

```bash
git fetch origin --tags
git checkout --detach refs/tags/vX.Y.Z
npm run install:all
npm run build
```

To follow `main`, use `git checkout main && git pull --ff-only origin main` instead of the tag. Restart SpotiQueue afterwards. Pending migrations run when it starts, or run `npm run migrate` beforehand.

Set `OSS_UPDATE_SCRIPT` to run your own command from the Updates page. It receives `OSS_UPDATE_REF` and `OSS_UPDATE_TRIGGER`, and its output goes to `.deploy/update.log`.

## Development

The Updates page hides the test update until you turn it on from the checkout:

```bash
npm run fake-update:on
```

Refresh `/account/updates`. The page then offers a test update. Installing it runs through progress, maintenance and a restart, then leaves the current version, branch and database in place. Auto-update and the GitHub webhook do not install a real update while this is on.

Turn it off again with:

```bash
npm run fake-update:off
```

Set mock releases to try the Updates page without calling GitHub:

```bash
export OSS_RELEASE_MOCK_JSON='[{"tag_name":"v99.0.0","name":"Dev preview","body":"Checkpoint release","published_at":"2026-01-01T00:00:00Z","html_url":"https://github.com/stroepwafel/spotiqueue/releases"}]'
```

## Publishing a release

The program version lives in `package.json`. The client and admin packages use the same version. A release tag is that version with a `v` prefix, such as `v1.0.1`. The Updates page and `npm run update:prod` install that tag.

GitHub only offers a manual run after the workflow file is on the default branch.

To publish a release:

1. Open the Actions tab.
2. Select Release.
3. Choose Run workflow.
4. Choose the default branch.
5. Choose major, minor, or patch.
6. Choose Run workflow.

The workflow bumps that version, commits the bump, tags the commit, and creates a GitHub release for the tag. Run it only when you want a new release.
