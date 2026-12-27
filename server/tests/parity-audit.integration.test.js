const { describe, it, before, after, beforeEach, afterEach } = require('node:test');
const assert = require('node:assert/strict');
const { startPgApp, skip } = require('./helpers/pgApp');
const { TRACKS } = require('./helpers/fakeSpotify');

describe('parity audit fixes', { skip }, () => {
  let app;
  let spotify;
  let localQueue;
  before(async () => {
    app = await startPgApp();
    spotify = require('../utils/spotify');
    localQueue = require('../utils/localQueue');
  });
  after(async () => { await app?.stop(); });
  beforeEach(() => app.spotify.reset());
  afterEach(() => { app.spotify.routes.length = 0; });

  const add = async (guest, i) => (await guest('/queue/add', { body: { track_id: TRACKS[i].id } })).body.queue_item_id;
  const tick = async (q) => {
    spotify.clearPlayerCaches(q.id);
    await localQueue.processInstancePlayback(q.instance);
  };
  const status = async (id) => (await app.db.queryOne('SELECT status FROM queue_items WHERE id = $1', [id])).status;
  const failToken = (code, data = { error: 'server_error' }, times = Infinity) => {
    let left = times;
    app.spotify.routes.push(({ url, body }) => {
      if (url.host !== 'accounts.spotify.com' || body.grant_type !== 'refresh_token' || left <= 0) return null;
      left -= 1;
      return { status: code, data };
    });
  };

  it('keeps the playing song through a failed Spotify read', async () => {
    const q = await app.createQueue();
    const g = await q.guest();
    const first = await add(g, 1);
    app.spotify.state.current = null;
    await tick(q);
    assert.equal(await status(first), 'playing');
    const second = await add(g, 2);

    spotify.clearTokenCache(q.id);
    failToken(502, undefined, 1);
    await tick(q);
    assert.equal(await status(first), 'playing');
    assert.equal(await status(second), 'pending');

    app.spotify.routes.push(({ url }) => (url.pathname.endsWith('/currently-playing') ? { status: 503, data: {} } : null));
    await tick(q);
    assert.equal(await status(first), 'playing');
    assert.equal(await status(second), 'pending');
  });

  it('reports an unreadable Spotify connection as needing a reconnect', async () => {
    const q = await app.createQueue();
    await app.db.query(`UPDATE instances SET spotify_refresh_token_enc = 'not-readable' WHERE id = $1`, [q.id]);
    const cur = await q.anon()('/queue/current');
    assert.equal(cur.status, 200, cur.text);
    assert.equal(cur.body.spotify.state, 'reconnect_required');
    const { instances } = (await app.owner('/api/platform/instances')).body;
    const row = instances.find((i) => i.id === q.id);
    assert.equal(row.spotify_connected, false);
    assert.equal(row.spotify_refresh_token_enc, undefined);
    const status = await q.admin('/auth/status');
    assert.equal(status.status, 200);
    assert.equal(status.body.connected, false);
    assert.equal((await q.admin('/admin/session')).body.instance.spotifyConnected, false);
    assert.equal((await app.owner(`/api/platform/instances/${q.slug}/spotify/status`)).body.connected, false);
  });

  it('keeps the queue available when only the Spotify queue read fails', async () => {
    for (const code of [401, 403, 502]) {
      const q = await app.createQueue();
      app.spotify.routes.length = 0;
      app.spotify.routes.push(({ url, method }) => (method === 'get' && url.pathname.endsWith('/me/player/queue') ? { status: code, data: {} } : null));
      const cur = await q.anon()('/queue/current');
      assert.equal(cur.status, 200, cur.text);
      assert.equal(cur.body.spotify.available, true, String(code));
      assert.equal(cur.body.currently_playing.id, TRACKS[0].id);
    }
  });

  it('clears the unavailable state as soon as Spotify reconnects', async () => {
    const q = await app.createQueue();
    failToken(400, { error: 'invalid_grant' });
    const before = await q.anon()('/queue/current');
    assert.equal(before.body.spotify.state, 'reconnect_required');
    app.spotify.routes.length = 0;

    const start = await q.admin('/auth/authorize');
    const state = new URL(start.body.authUrl).searchParams.get('state');
    const done = await app.owner(`/api/platform/account/spotify/callback?code=abc&state=${state}`);
    assert.match(done.location, /connected=1/);
    const after = await q.anon()('/queue/current');
    assert.equal(after.body.spotify.available, true);
  });

  it('labels allowlist entries that only hold a provider id', async () => {
    const q = await app.createQueue();
    await app.db.query(`INSERT INTO guest_whitelist (instance_id, allowed_github_id) VALUES ($1, '12345')`, [q.id]);
    await app.db.query(`INSERT INTO guest_whitelist (instance_id, allowed_google_id) VALUES ($1, 'g-1')`, [q.id]);
    await app.db.query(`INSERT INTO guest_identities (google_id, google_username) VALUES ('g-1', 'Gina')`);
    const { entries } = (await q.admin('/admin/guest-whitelist')).body;
    const github = entries.find((e) => e.allowed_github_id === '12345');
    const google = entries.find((e) => e.allowed_google_id === 'g-1');
    assert.equal(github.label, 'GitHub ID 12345');
    assert.equal(google.label, 'Gina');
    assert.equal(google.provider_account, 'Google ID g-1');
  });

  it('imports legacy Spotify environment credentials once', async () => {
    const { importLegacySpotifyEnv } = require('../db');
    const { decrypt } = require('../utils/encryption');
    const clear = () => app.db.query('UPDATE users SET spotify_client_id = NULL, spotify_client_secret_enc = NULL');
    const read = () => app.db.queryOne('SELECT spotify_client_id, spotify_client_secret_enc FROM users');
    process.env.SPOTIFY_CLIENT_ID = 'old-id';
    process.env.SPOTIFY_CLIENT_SECRET = 'old-secret';
    try {
      await clear();
      await importLegacySpotifyEnv();
      const row = await read();
      assert.equal(row.spotify_client_id, 'old-id');
      assert.equal(decrypt(row.spotify_client_secret_enc), 'old-secret');
      await clear();
      await importLegacySpotifyEnv();
      assert.equal((await read()).spotify_client_id, null);
    } finally {
      delete process.env.SPOTIFY_CLIENT_ID;
      delete process.env.SPOTIFY_CLIENT_SECRET;
    }
  });
});
