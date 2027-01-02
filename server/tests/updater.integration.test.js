const { describe, it, before, after, beforeEach } = require('node:test');
const assert = require('node:assert/strict');
const crypto = require('crypto');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { startPgApp, skip } = require('./helpers/pgApp');

const RELEASES = [
  { tag_name: 'v1.0.0', name: 'One' },
  { tag_name: 'v1.2.0', name: 'Three', body: 'Notes' },
  { tag_name: 'v1.1.0', name: 'Two' },
  { tag_name: 'v2.0.0-beta', prerelease: true },
  { tag_name: 'v3.0.0', draft: true }
];

describe('release notes and updater', { skip }, () => {
  let app;
  let updater;
  let dir;
  const api = (p, opts) => app.owner(`/api/platform/releases${p}`, opts);
  const settings = (body) => api('/settings', { method: 'PATCH', body });
  const state = () => JSON.parse(fs.readFileSync(path.join(dir, 'update-state.json'), 'utf8'));
  const settle = async () => {
    for (let i = 0; i < 100 && state().status === 'running'; i += 1) await new Promise((r) => setTimeout(r, 30));
    return state();
  };
  const webhook = (body, { event = 'push', secret = 'hook' } = {}) => {
    const raw = JSON.stringify(body);
    const sig = `sha256=${crypto.createHmac('sha256', secret).update(raw).digest('hex')}`;
    return app.client()('/api/platform/releases/github-webhook', { body, headers: { 'x-hub-signature-256': sig, 'x-github-event': event } });
  };

  before(async () => {
    dir = fs.mkdtempSync(path.join(os.tmpdir(), 'sq-deploy-'));
    process.env.SPOTIQUEUE_DEPLOY_DIR = dir;
    process.env.OSS_RELEASE_MOCK_JSON = JSON.stringify(RELEASES);
    process.env.OSS_APP_VERSION = '1.0.0';
    process.env.OSS_FAKE_UPDATE_DELAY_MS = '40';
    app = await startPgApp();
    updater = require('../utils/ossUpdate');
    updater.setFakeUpdateRestart(() => {});
  });
  after(async () => {
    updater?.setFakeUpdateRestart();
    await app?.stop();
    fs.rmSync(dir, { recursive: true, force: true });
    fs.rmSync(path.join(__dirname, '../..', '.maintenance'), { force: true });
  });
  beforeEach(async () => {
    fs.rmSync(path.join(dir, 'update-state.json'), { force: true });
    fs.rmSync(path.join(__dirname, '../..', '.maintenance'), { force: true });
    process.env.OSS_UPDATE_SCRIPT = 'echo "ref=$OSS_UPDATE_REF trigger=$OSS_UPDATE_TRIGGER"';
    await app.db.query(`DELETE FROM platform_settings WHERE key LIKE 'oss_%'`);
  });

  it('lists published releases newest first and marks only newer ones unread', async () => {
    const { body } = await api('/status');
    assert.deepEqual(body.releases.map((r) => r.tag), ['v1.2.0', 'v1.1.0', 'v1.0.0']);
    assert.equal(body.acknowledgedTag, 'v1.0.0');
    assert.deepEqual(body.releasesSinceAcknowledged.map((r) => r.tag), ['v1.2.0', 'v1.1.0']);
    assert.equal(body.updateAvailable, true);
    assert.equal(body.updateTarget.ref, 'v1.2.0');
    assert.equal(body.settings.uiUpdateEnabled, undefined);

    assert.equal((await api('/acknowledge', { body: { tag: 'v1.2.0' } })).status, 200);
    assert.equal((await api('/status')).body.hasUnacknowledged, false);
    assert.equal((await app.owner('/api/platform/session')).body.user.lastSeenReleaseNotesVersion, 'v1.2.0');
  });

  it('validates settings and stores the webhook secret encrypted', async () => {
    assert.equal((await settings({ autoUpdateEnabled: 'yes' })).status, 400);
    assert.equal((await settings({ webhookSecret: 'x'.repeat(513) })).status, 400);
    const saved = await settings({ webhookSecret: 'hook' });
    assert.equal(saved.body.settings.webhookSecretConfigured, true);
    const row = await app.db.queryOne(`SELECT value FROM platform_settings WHERE key = 'oss_update_webhook_secret'`);
    assert.match(row.value, /^enc:v1:/);
    assert.equal((await settings({ webhookSecret: '' })).body.settings.webhookSecretConfigured, false);
  });

  it('lets a saved choice override the environment default', async () => {
    process.env.OSS_AUTO_UPDATE_ENABLED = 'true';
    try {
      assert.equal((await updater.getOssUpdateSettings()).autoUpdateEnabled, true);
      await settings({ autoUpdateEnabled: false });
      assert.equal((await updater.getOssUpdateSettings()).autoUpdateEnabled, false);
    } finally {
      delete process.env.OSS_AUTO_UPDATE_ENABLED;
    }
  });

  it('installs the latest release tag and logs the output', async () => {
    const res = await api('/trigger-update', { body: {} });
    assert.equal(res.status, 200, res.text);
    assert.equal(res.body.ref, 'v1.2.0');
    assert.equal((await settle()).status, 'succeeded');
    assert.match(fs.readFileSync(path.join(dir, 'update.log'), 'utf8'), /ref=v1.2.0 trigger=ui/);
    assert.equal((await api('/updater')).body.lastRun.ref, 'v1.2.0');
  });

  it('refuses a second update while one is running', async () => {
    process.env.OSS_UPDATE_SCRIPT = 'sleep 0.3';
    assert.equal((await api('/trigger-update', { body: {} })).status, 200);
    const again = await api('/trigger-update', { body: {} });
    assert.equal(again.status, 409);
    assert.equal(again.body.code, 'update_running');
    await settle();
  });

  it('ignores the removed update-button setting and still installs from the page', async () => {
    process.env.OSS_UI_UPDATE_ENABLED = 'false';
    try {
      await app.db.query(
        `INSERT INTO platform_settings (key, value, updated_at) VALUES ('oss_ui_update_enabled', 'false', NOW())
         ON CONFLICT (key) DO UPDATE SET value = 'false', updated_at = NOW()`
      );
      assert.equal((await settings({ uiUpdateEnabled: false })).status, 400);
      assert.equal((await updater.getOssUpdateSettings()).uiUpdateEnabled, undefined);
      const res = await api('/trigger-update', { body: {} });
      assert.equal(res.status, 200, res.text);
      assert.equal((await settle()).status, 'succeeded');
    } finally {
      delete process.env.OSS_UI_UPDATE_ENABLED;
    }
  });

  it('gives Docker installs the update command', async () => {
    delete process.env.OSS_UPDATE_SCRIPT;
    process.env.SPOTIQUEUE_DOCKER = '1';
    try {
      const { body } = await api('/updater');
      assert.equal(body.kind, 'docker');
      assert.equal(body.supported, false);
      assert.equal(body.command, 'git pull && docker compose up -d --build');
      assert.equal((await api('/trigger-update', { body: {} })).body.code, 'update_unsupported');
    } finally {
      delete process.env.SPOTIQUEUE_DOCKER;
    }
  });

  it('gives git checkouts outside systemd the manual update steps', async () => {
    delete process.env.OSS_UPDATE_SCRIPT;
    const saved = process.env.INVOCATION_ID;
    delete process.env.INVOCATION_ID;
    try {
      const { body } = await api('/status');
      if (body.updater.kind !== 'git') return;
      assert.equal(body.updater.command, 'git fetch origin --tags && git checkout --detach refs/tags/v1.2.0 && npm run install:all && npm run build');
      assert.match(updater.manualUpdateCommand('main'), /git pull --ff-only origin main/);
      const res = await settings({ autoUpdateEnabled: true });
      assert.equal(res.status, 409);
      assert.equal(res.body.code, 'update_unsupported');
      assert.equal((await settings({ trackMainEnabled: true })).status, 200);
    } finally {
      if (saved !== undefined) process.env.INVOCATION_ID = saved;
    }
  });

  it('only treats a systemd unit for this checkout as its own', () => {
    const file = path.join(dir, 'unit.service');
    fs.writeFileSync(file, '[Service]\nWorkingDirectory=/opt/spotiqueue\n');
    assert.equal(updater.unitRunsCheckout(file, '/opt/spotiqueue'), true);
    assert.equal(updater.unitRunsCheckout(file, '/opt/spoti'), false);
    fs.writeFileSync(file, '[Service]\nExecStart=/usr/bin/pm2 resurrect\n');
    assert.equal(updater.unitRunsCheckout(file, '/opt/spotiqueue'), false);
  });

  it('compares main and finds the running release through GitHub', async () => {
    const { getRunningCommit } = require('../utils/ossVersion');
    const commit = getRunningCommit();
    assert.match(commit, /^[0-9a-f]{40}$/);
    const mock = process.env.OSS_RELEASE_MOCK_JSON;
    delete process.env.OSS_RELEASE_MOCK_JSON;
    delete process.env.OSS_APP_VERSION;
    const main = commit;
    app.spotify.routes.push(({ url }) => {
      if (url.host !== 'api.github.com') return null;
      if (url.pathname.endsWith('/releases')) return { data: RELEASES };
      if (url.pathname.endsWith('/commits/main')) return { data: { sha: main } };
      const m = url.pathname.match(/\/compare\/([^.]+\.[^.]+\.[^.]+)\.\.\./);
      if (m) return { data: { status: m[1] === 'v1.2.0' ? 'behind' : 'ahead' } };
      return { status: 404, data: {} };
    });
    try {
      const { body } = await api('/status');
      assert.equal(body.runningVersion, '1.1.0');
      assert.equal(body.updateTarget.ref, 'v1.2.0');
      assert.equal(body.updateAvailable, true);
      await settings({ trackMainEnabled: true });
      const same = (await api('/status')).body;
      assert.equal(same.updateTarget.known, true);
      assert.equal(same.updateAvailable, false);
    } finally {
      app.spotify.routes.length = 0;
      process.env.OSS_RELEASE_MOCK_JSON = mock;
      process.env.OSS_APP_VERSION = '1.0.0';
    }
  });

  it('auto-updates once and does not retry a failed release', async () => {
    assert.equal(await updater.checkForAutoUpdate(), false);
    await settings({ autoUpdateEnabled: true });
    process.env.OSS_UPDATE_SCRIPT = 'exit 1';
    assert.equal(await updater.checkForAutoUpdate(), true);
    const failed = await settle();
    assert.equal(failed.status, 'failed');
    assert.equal(failed.trigger, 'auto');
    assert.equal(await updater.checkForAutoUpdate(), false);
  });

  it('follows main from a signed push webhook', async () => {
    await settings({ webhookSecret: 'hook' });
    const push = { ref: 'refs/heads/main' };
    assert.equal((await webhook(push, { secret: 'wrong' })).status, 401);
    assert.equal((await webhook({}, { event: 'ping' })).body.pong, true);
    assert.equal((await webhook(push)).body.reason, 'track_main_disabled');
    await settings({ trackMainEnabled: true });
    assert.equal((await webhook(push)).body.reason, 'auto_update_disabled');
    await settings({ autoUpdateEnabled: true });
    assert.equal((await webhook({ ref: 'refs/heads/dev' })).body.ignored, true);
    const res = await webhook(push);
    assert.equal(res.body.update.ref, 'main');
    assert.equal((await settle()).trigger, 'webhook');
  });

  it('requires a session', async () => {
    assert.equal((await app.client()('/api/platform/releases/status')).status, 401);
    assert.equal((await app.client()('/api/platform/releases/updater')).status, 401);
  });

  it('keeps the fake update setting off by default', async () => {
    const { body } = await api('/status');
    assert.equal(body.settings.fakeUpdateEnabled, false);
    assert.notEqual(body.updateTarget?.kind, 'test');
  });

  it('pretends an update is available and installs it without changing git or the database', async () => {
    const { execFileSync } = require('child_process');
    const root = path.join(__dirname, '../..');
    const head = () => execFileSync('git', ['-C', root, 'rev-parse', 'HEAD'], { encoding: 'utf8' }).trim();
    const branch = () => execFileSync('git', ['-C', root, 'rev-parse', '--abbrev-ref', 'HEAD'], { encoding: 'utf8' }).trim();
    const beforeHead = head();
    const beforeBranch = branch();
    const beforeUsers = (await app.db.queryOne('SELECT count(*)::int AS n FROM users')).n;
    const beforeMigrations = (await app.db.query('SELECT name FROM schema_migrations ORDER BY name')).rows.map((r) => r.name);

    assert.equal((await settings({ fakeUpdateEnabled: true })).status, 400);
    await updater.setFakeUpdateEnabled(true);
    const status = (await api('/status')).body;
    assert.equal(status.settings.fakeUpdateEnabled, true);
    assert.equal(status.updateAvailable, true);
    assert.equal(status.updateTarget.kind, 'test');
    assert.equal(status.updateTarget.ref, 'test');

    const started = await api('/trigger-update', { body: {} });
    assert.equal(started.status, 200, started.text);
    assert.equal(started.body.ref, 'test');
    assert.equal(started.body.fake, true);

    let sawMaintenance = false;
    for (let i = 0; i < 80; i += 1) {
      if (fs.existsSync(path.join(root, '.maintenance'))) sawMaintenance = true;
      if (state().status !== 'running') break;
      await new Promise((r) => setTimeout(r, 20));
    }
    const done = state();
    assert.equal(done.status, 'succeeded');
    assert.equal(done.ref, 'test');
    assert.equal(done.fake, true);
    assert.equal(sawMaintenance, true);
    assert.equal(fs.existsSync(path.join(root, '.maintenance')), false);
    assert.match(fs.readFileSync(path.join(dir, 'update.log'), 'utf8'), /test update/i);

    assert.equal(head(), beforeHead);
    assert.equal(branch(), beforeBranch);
    assert.equal((await app.db.queryOne('SELECT count(*)::int AS n FROM users')).n, beforeUsers);
    assert.deepEqual((await app.db.query('SELECT name FROM schema_migrations ORDER BY name')).rows.map((r) => r.name), beforeMigrations);

    const after = (await api('/status')).body;
    assert.equal(after.runningVersion, status.runningVersion);
    assert.equal(after.updateAvailable, true);
    assert.equal(after.updater.lastRun.fake, true);
  });

  it('does not auto-update or follow a webhook while the fake update setting is on', async () => {
    await updater.setFakeUpdateEnabled(true);
    await settings({ autoUpdateEnabled: true, trackMainEnabled: true, webhookSecret: 'hook' });
    assert.equal(await updater.checkForAutoUpdate(), false);
    assert.equal((await webhook({ ref: 'refs/heads/main' })).body.reason, 'fake_update');
    assert.equal(fs.existsSync(path.join(dir, 'update-state.json')), false);
  });

  it('installs a test update without an update-button setting', async () => {
    await updater.setFakeUpdateEnabled(true);
    const res = await api('/trigger-update', { body: {} });
    assert.equal(res.status, 200, res.text);
    assert.equal(res.body.fake, true);
    for (let i = 0; i < 80 && state().status === 'running'; i += 1) await new Promise((r) => setTimeout(r, 20));
    assert.equal(state().status, 'succeeded');
  });

  it('turns the test update on and off from the checkout commands', async () => {
    const { execFileSync } = require('child_process');
    const root = path.join(__dirname, '../..');
    const run = (mode) => execFileSync(process.execPath, ['scripts/fake-update.mjs', mode], {
      cwd: root,
      env: { ...process.env, DATABASE_URL: process.env.DATABASE_URL },
      encoding: 'utf8'
    });
    assert.match(run('on'), /Test update is on/);
    assert.equal((await api('/status')).body.settings.fakeUpdateEnabled, true);
    assert.equal((await api('/status')).body.updateTarget.kind, 'test');
    assert.match(run('off'), /Test update is off/);
    const off = (await api('/status')).body;
    assert.equal(off.settings.fakeUpdateEnabled, false);
    assert.notEqual(off.updateTarget?.kind, 'test');
  });
});
