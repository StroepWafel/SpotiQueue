const { describe, it, before, after } = require('node:test');
const assert = require('node:assert/strict');
const { startPgApp, skip } = require('./helpers/pgApp');
const { TRACKS } = require('./helpers/fakeSpotify');

describe('Spotify connect and statistics', { skip }, () => {
  let app;
  before(async () => { app = await startPgApp(); });
  after(async () => { await app?.stop(); });

  it('connects and disconnects one queue through the account callback', async () => {
    const q = await app.createQueue();
    const other = await app.createQueue();
    assert.equal((await q.anon()('/auth/status')).status, 401);
    assert.equal((await q.anon()('/auth/authorize')).status, 401);
    assert.equal((await q.admin('/auth/credentials', { method: 'PUT', body: {} })).status, 410);
    assert.equal((await app.owner(`/api/platform/instances/${q.slug}/spotify/credentials`, { method: 'DELETE' })).status, 410);

    assert.equal((await q.admin('/auth/disconnect', { body: {} })).body.success, true);
    assert.equal((await q.admin('/auth/status')).body.connected, false);
    assert.equal((await other.admin('/auth/status')).body.connected, true);

    const start = await q.admin('/auth/authorize');
    const auth = new URL(start.body.authUrl);
    assert.equal(auth.searchParams.get('show_dialog'), 'true');
    const state = auth.searchParams.get('state');
    const cb = `/api/platform/account/spotify/callback?code=abc&state=${state}`;

    const stranger = await app.client()(cb);
    assert.match(stranger.location, /p=spotify&error=spotify_owner_required/);
    const done = await app.owner(cb);
    assert.equal(done.location, `http://localhost:3000/${q.slug}/admin?p=spotify&connected=1`);
    const status = (await q.admin('/auth/status')).body;
    assert.equal(status.connected, true);
    assert.equal(status.spotify_display_name, 'Fake Host');
    assert.equal(status.has_client_credentials, true);

    const replay = await app.owner(cb);
    assert.equal(replay.location, 'http://localhost:3000/account/settings?p=spotify&error=spotify_auth_invalid');
    await q.admin('/auth/authorize');
    const denied = await app.owner('/api/platform/account/spotify/callback?error=access_denied');
    assert.equal(denied.location, `http://localhost:3000/${q.slug}/admin?p=spotify&error=access_denied`);
  });

  it('aggregates statistics for each range', async () => {
    const q = await app.createQueue({ voting_enabled: 'true' });
    const a = await q.guest();
    const b = await q.guest();
    assert.equal((await q.anon()('/admin/stats')).status, 401);
    const add = async (i) => assert.equal((await a('/queue/add', { body: { track_id: TRACKS[i].id } })).status, 200);
    await add(1);
    await app.db.query("UPDATE queue_items SET status = 'played', finished_at = NOW() WHERE instance_id = $1", [q.id]);
    await add(2);
    await add(1);
    const item = await app.db.queryOne("SELECT id FROM queue_items WHERE instance_id = $1 AND track_id = $2 AND status = 'pending'", [q.id, TRACKS[1].id]);
    assert.equal((await b('/queue/vote', { body: { queue_item_id: item.id, direction: 1 } })).status, 200);
    await app.db.query(
      `INSERT INTO queue_attempts (instance_id, fingerprint_id, track_id, status, error_message) VALUES ($1, 'x', 'y', 'failed', 'Track is banned')`,
      [q.id]
    );
    await app.db.query('INSERT INTO queue_depth_samples (instance_id, sampled_at, pending, handed_off, playing) VALUES ($1, $2, 3, 0, 0)', [q.id, Math.floor(Date.now() / 1000)]);

    const stats = (await q.admin('/admin/stats')).body;
    assert.equal(stats.series.range, '7d');
    assert.equal(stats.series.buckets.length, 8);
    assert.deepEqual(stats.queue_attempts, { total: 4, successful: 3, failed: 1 });
    assert.equal(stats.insights.unique_guests, 2);
    assert.equal(stats.insights.repeat_rate_pct, 33.3);
    assert.equal(stats.insights.peak_hours.length, 24);
    assert.equal(stats.breakdown.top_tracks[0].count, 2);
    assert.equal(stats.breakdown.votes.top_tracks[0].up, stats.breakdown.votes.up);
    assert.equal(stats.breakdown.bans.blocked_attempts, 1);
    assert.equal(stats.breakdown.queue_outcomes.played, 1);
    assert.equal(stats.breakdown.queue_depth_series.at(-1).pending_avg, 3);
    assert.equal((await q.admin('/admin/stats?range=30d')).body.series.buckets.length, 31);
    assert.equal((await q.admin('/admin/stats?range=bogus')).body.series.range, '24h');
  });
});
