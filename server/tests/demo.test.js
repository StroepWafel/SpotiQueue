const { describe, it, before, beforeEach } = require('node:test');
const assert = require('node:assert/strict');
const { loadEsm } = require('./helpers/esm');
const { ALLOWED_INSTANCE_CONFIG_KEYS } = require('../utils/configValidation');

describe('demo backend', () => {
  let demo;
  const call = (method, url, data, params) => demo.handleDemoRequest({ method, url, data: data && JSON.stringify(data), params });
  const get = (url, params) => call('get', url, null, params);
  const post = (url, data = {}) => call('post', url, data);
  const config = (values) => assert.equal(call('put', '/api/config', values).status, 200);
  const freeTrack = () => {
    const q = get('/api/queue/current').data;
    const used = new Set([q.currently_playing?.id, ...q.queue.map((t) => t.id)]);
    const denied = new Set(get('/api/admin/songs', { list: 'deny' }).data.entries.map((e) => e.track_id));
    return get('/api/admin/songs', { list: 'allow' }).data.entries.map((e) => e.track_id).concat(allTracks())
      .find((id) => !used.has(id) && !denied.has(id));
  };
  const allTracks = () => ['a', 'e', 'i', 'o', 'u'].flatMap((query) => post('/api/admin/songs/search', { query }).data.tracks.map((t) => t.id));

  before(async () => {
    const store = new Map();
    globalThis.localStorage = {
      getItem: (k) => store.get(k) ?? null,
      setItem: (k, v) => store.set(k, String(v)),
      removeItem: (k) => store.delete(k)
    };
    demo = await loadEsm('client/src/demo/handlers.js');
    demo.setDemoBase('/SpotiQueue/admin/');
  });
  beforeEach(() => call('delete', '/api/platform/instances/demo'));

  it('covers every config key the server accepts', () => {
    assert.deepEqual(Object.keys(get('/api/config').data.config).sort(), [...ALLOWED_INSTANCE_CONFIG_KEYS].sort());
  });

  it('opens the admin without signing in and links back to the demo queue', () => {
    assert.equal(get('/api/admin/session').data.authenticated, true);
    assert.equal(get('/api/admin/client-url').data.url, 'http://localhost/SpotiQueue/');
    assert.equal(get('/api/config/public').data.admin_panel_url, 'http://localhost/SpotiQueue/admin/');
  });

  it('queues, votes and undoes as a guest', () => {
    post('/api/fingerprint/generate');
    const id = freeTrack();
    const added = post('/api/queue/add', { track_id: id });
    assert.equal(added.status, 200, JSON.stringify(added.data));
    assert.equal(post('/api/queue/add', { track_id: id }).status, 409);
    const item = get('/api/queue/current').data.queue.find((t) => t.id === id);
    assert.equal(item.is_mine, true);
    assert.equal(post('/api/queue/vote', { queue_item_id: item.queue_item_id }).status, 400);
    const other = get('/api/queue/current').data.queue.find((t) => t.queue_item_id && !t.is_mine);
    assert.equal(post('/api/queue/vote', { queue_item_id: other.queue_item_id, direction: 1 }).data.userVote, 1);
    assert.equal(post('/api/queue/vote', { queue_item_id: other.queue_item_id, direction: 1 }).data.userVote, null);
    assert.equal(post('/api/queue/undo', { queue_item_id: item.queue_item_id }).status, 200);
    assert.ok(!get('/api/queue/current').data.queue.some((t) => t.queue_item_id === item.queue_item_id));
  });

  it('applies admin settings to the guest queue', () => {
    config({ queueing_enabled: 'false' });
    assert.equal(post('/api/queue/search', { query: 'a' }).status, 503);
    config({ queueing_enabled: 'true', prequeue_enabled: 'true' });
    const pending = post('/api/prequeue/submit', { track_id: freeTrack() });
    assert.equal(pending.status, 200, JSON.stringify(pending.data));
    assert.equal(post(`/api/prequeue/approve/${pending.data.prequeue_id}`).status, 200);
  });

  it('applies every queue theme except SpotiQueue', () => {
    assert.deepEqual(get('/api/config/public').data.theme, { enabled: false, colors: null });
    config({ active_theme: 'sunset' });
    assert.equal(get('/api/config/public').data.theme.enabled, true);
    assert.equal(get('/api/config/public').data.theme.colors.dark.primary, '#ff8c42');
    config({ active_theme: 'spotiqueue' });
    assert.deepEqual(get('/api/config/public').data.theme, { enabled: false, colors: null });
  });

  it('simulates guest sign-in and the allowlist', () => {
    config({ require_google_auth: 'required', guest_whitelist_enabled: 'true' });
    assert.equal(post('/api/fingerprint/generate').data.requires_google_auth, true);
    assert.equal(get('/api/google/login').data.authUrl, 'http://localhost/SpotiQueue/?google_auth=success');
    const guest = post('/api/fingerprint/generate', { username: 'Visitor' }).data;
    assert.equal(guest.guest_authenticated, true);
    assert.equal(guest.guest_allowlisted, false);
    assert.equal(post('/api/fingerprint/whitelist-request', { message: 'hi' }).status, 200);
    const request = get('/api/admin/guest-whitelist/requests').data.requests.find((r) => r.message === 'hi');
    assert.equal(post(`/api/admin/guest-whitelist/requests/${request.id}/approve`).status, 200);
    assert.ok(get('/api/admin/guest-whitelist').data.entries.every((e) => 'provider_account' in e));
    assert.equal(post('/api/fingerprint/generate').data.guest_allowlisted, true);
  });

  it('controls playback and reconnects Spotify', () => {
    const next = get('/api/admin/queue').data.queue[0];
    assert.equal(post('/api/admin/queue/skip').data.currently_playing.queue_item_id, next.queue_item_id);
    post('/api/admin/queue/pause');
    assert.equal(get('/api/now-playing').data.track.is_playing, false);
    post('/api/auth/disconnect');
    assert.equal(get('/api/queue/current').data.spotify.available, false);
    assert.match(get('/api/auth/authorize').data.authUrl, /\/admin\/\?p=spotify&connected=1$/);
    assert.equal(get('/api/auth/status').data.connected, true);
  });

  it('manages song lists, playlists and requests', () => {
    const id = freeTrack();
    post('/api/admin/songs', { list: 'deny', track_id: id });
    assert.equal(post('/api/queue/add', { track_id: id }).data.code, 'track_banned');
    call('delete', `/api/admin/songs/deny/${id}`);
    const imported = post('/api/admin/songs/playlists', { list_type: 'allow', playlist_url: 'https://open.spotify.com/playlist/abc123' });
    assert.equal(imported.data.track_count, 3);
    assert.equal(get(`/api/admin/songs/playlists/${imported.data.playlist.id}/songs`).data.total, 3);
    const request = get('/api/admin/songs/requests').data.requests[0];
    assert.equal(post(`/api/admin/songs/requests/${request.id}/approve`).status, 200);
    assert.equal(get('/api/admin/songs/check', { track_id: request.track_id }).data.whitelisted, true);
  });

  it('builds statistics for every range', () => {
    for (const range of ['24h', '7d', '30d', 'all']) {
      const res = get('/api/admin/stats', { range });
      assert.equal(res.status, 200);
      assert.ok(Object.keys(res.data).length > 5);
    }
  });

  it('resets the demo when the queue is deleted', () => {
    post('/api/admin/queue/clear');
    assert.equal(get('/api/admin/queue').data.spotiqueue_count, 0);
    call('delete', '/api/platform/instances/demo');
    assert.ok(get('/api/admin/queue').data.spotiqueue_count > 0);
  });
});
