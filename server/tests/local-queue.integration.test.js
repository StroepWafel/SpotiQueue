const { describe, it, before, after, beforeEach } = require('node:test');
const assert = require('node:assert/strict');
const { startPgApp, skip } = require('./helpers/pgApp');
const { TRACKS } = require('./helpers/fakeSpotify');

describe('local queue engine', { skip }, () => {
  let app;
  before(async () => { app = await startPgApp(); });
  after(async () => { await app?.stop(); });
  beforeEach(() => app.spotify.reset());

  const add = (guest, i) => guest('/queue/add', { body: { track_id: TRACKS[i].id } });
  const local = (body) => body.queue.filter((t) => t.source === 'spotiqueue');
  const tick = async (q) => {
    require('../utils/spotify').clearPlayerCaches(q.id);
    await require('../utils/localQueue').processInstancePlayback(q.instance);
  };
  const status = async (id) => (await app.db.queryOne('SELECT status FROM queue_items WHERE id = $1', [id])).status;

  it('stores adds locally and rejects duplicates', async () => {
    const q = await app.createQueue();
    const g = await q.guest();
    const r = await add(g, 1);
    assert.equal(r.status, 200, r.text);
    assert.equal(r.body.pending, false);
    assert.equal(app.spotify.state.queue.length, 0);
    assert.equal((await add(g, 1)).status, 409);
    const cur = await g('/queue/current');
    const [row] = local(cur.body);
    assert.equal(row.queue_item_id, r.body.queue_item_id);
    assert.equal(row.is_mine, true);
    assert.equal(row.fingerprint_id, undefined);
    assert.equal(row.guest_label, undefined);
    const other = await (await q.guest())('/queue/current');
    assert.equal(local(other.body)[0].is_mine, false);
  });

  it('searches and accepts a pasted URL', async () => {
    const q = await app.createQueue({ ban_explicit: 'true' });
    const g = await q.guest();
    assert.equal((await q.anon()('/queue/search', { body: { query: 'Song' } })).status, 400);
    assert.equal((await g('/queue/search', { body: { query: 5 } })).status, 400);
    const r = await g('/queue/search', { body: { query: 'Song 1' } });
    assert.ok(r.body.tracks.length > 0);
    assert.ok(r.body.tracks.every((t) => !t.explicit));
    const u = await g('/queue/add', { body: { track_url: `https://open.spotify.com/track/${TRACKS[2].id}` } });
    assert.equal(u.status, 200, u.text);
    assert.equal((await add(g, 11)).status, 403);
  });

  it('undoes the latest own song and refunds the cooldown', async () => {
    const q = await app.createQueue({ fingerprinting_enabled: 'true', songs_before_cooldown: '1' });
    const g = await q.guest();
    const first = await add(g, 1);
    assert.equal((await add(g, 2)).status, 429);
    const other = await q.guest();
    assert.equal((await other('/queue/undo', { body: { queue_item_id: first.body.queue_item_id } })).status, 404);
    const undo = await g('/queue/undo', { body: { queue_item_id: first.body.queue_item_id } });
    assert.equal(undo.status, 200, undo.text);
    assert.equal(await status(first.body.queue_item_id), 'removed');
    assert.equal((await add(g, 2)).status, 200);
    await q.config('queue_undo_enabled', 'false');
    assert.equal((await g('/queue/undo', { body: {} })).status, 503);
  });

  it('votes per queue item and bumps songs', async () => {
    const q = await app.createQueue({ voting_enabled: 'true', vote_bump_enabled: 'true', vote_bump_first_threshold: '1' });
    const a = await q.guest();
    const b = await q.guest();
    const ids = [];
    for (const i of [1, 2, 3]) ids.push((await add(a, i)).body.queue_item_id);
    assert.equal((await a('/queue/vote', { body: { queue_item_id: ids[2], direction: 1 } })).status, 400);
    assert.equal((await b('/queue/vote', { body: { queue_item_id: 'nope', direction: 1 } })).status, 400);
    const v = await b('/queue/vote', { body: { queue_item_id: ids[2], direction: 1 } });
    assert.equal(v.body.votes, 1);
    const votes = await b('/queue/votes');
    assert.equal(votes.body.by, 'queue_item_id');
    assert.equal(votes.body.userVotes[ids[2]], 1);
    const rows = local((await b('/queue/current')).body);
    assert.equal(rows.find((r) => r.queue_item_id === ids[2]).vote_steps, 1);
    const down = await b('/queue/vote', { body: { queue_item_id: ids[2], direction: -1 } });
    assert.equal(down.body.votes, -1);
    const off = await b('/queue/vote', { body: { queue_item_id: ids[2], direction: -1 } });
    assert.equal(off.body.userVote, null);

    await b('/queue/vote', { body: { queue_item_id: ids[0], direction: 1 } });
    await q.admin(`/admin/queue/items/${ids[0]}`, { method: 'DELETE' });
    const again = (await add(a, 1)).body.queue_item_id;
    const revote = await b('/queue/vote', { body: { queue_item_id: again, direction: 1 } });
    assert.equal(revote.status, 200, revote.text);
  });

  it('validates vote bump settings and exposes estimates', async () => {
    const q = await app.createQueue();
    const bad = await q.admin('/config', { method: 'PUT', body: { vote_bump_growth: '0.5' } });
    assert.equal(bad.status, 400);
    assert.equal(bad.body.code, 'invalid_vote_bump_growth');
    assert.equal((await q.admin('/config/vote_bump_max_steps', { method: 'PUT', body: { value: '11' } })).status, 400);
    const cfg = await q.admin('/config');
    assert.deepEqual(cfg.body.vote_bump_preview.map((s) => s.votes), [3, 10, 33]);
    await q.admin('/config', { method: 'PUT', body: { guest_show_song_time_until: 'true' } });
    const pub = await q.anon()('/config/public');
    assert.equal(pub.body.guest_show_song_time_until, true);
    assert.equal(pub.body.bigscreen_show_song_time_until, false);
  });

  it('hands the next song to Spotify near the end of a track', async () => {
    const q = await app.createQueue();
    const g = await q.guest();
    const id = (await add(g, 1)).body.queue_item_id;
    await tick(q);
    assert.equal(await status(id), 'pending');
    app.spotify.state.progress = 195000;
    await tick(q);
    assert.equal(await status(id), 'handed_off');
    assert.equal(app.spotify.state.queue[0].id, TRACKS[1].id);
    app.spotify.state.current = app.spotify.state.queue.shift();
    app.spotify.state.progress = 1000;
    await tick(q);
    assert.equal(await status(id), 'playing');
    const np = await g('/now-playing');
    assert.equal(np.body.track.id, TRACKS[1].id);
    assert.ok(np.body.server_time);
  });

  it('starts the next song when Spotify is idle', async () => {
    const q = await app.createQueue();
    const id = (await add(await q.guest(), 1)).body.queue_item_id;
    app.spotify.state.current = null;
    await tick(q);
    assert.equal(await status(id), 'playing');
    assert.equal(app.spotify.state.current.id, TRACKS[1].id);
  });

  it('lets the admin reorder, moderate and control playback', async () => {
    const q = await app.createQueue();
    const g = await q.guest();
    const h = await q.guest();
    assert.equal((await g('/admin/queue')).status, 401);
    const a = (await add(g, 1)).body.queue_item_id;
    const b = (await add(g, 2)).body.queue_item_id;
    const c = (await add(h, 3)).body.queue_item_id;
    assert.equal((await q.admin('/admin/queue/reorder', { body: { ordered_ids: ['x'] } })).status, 400);
    await q.admin('/admin/queue/reorder', { body: { ordered_ids: [c, b, a] } });
    const view = await q.admin('/admin/queue');
    assert.deepEqual(local(view.body).map((t) => t.queue_item_id), [c, b, a]);
    assert.ok(local(view.body)[0].fingerprint_id);
    assert.equal((await q.admin(`/admin/queue/items/${c}/force-cooldown`, { method: 'POST' })).status, 200);
    assert.equal((await q.admin(`/admin/queue/items/${c}/block-device`, { method: 'POST' })).status, 200);
    assert.equal((await add(h, 4)).status, 403);
    assert.equal((await q.admin(`/admin/queue/items/${a}/ban-track`, { method: 'POST' })).status, 200);
    assert.equal((await add(g, 1)).status, 403);

    assert.equal((await q.admin('/admin/queue/pause', { method: 'POST' })).status, 200);
    assert.equal(app.spotify.state.playing, false);
    assert.equal((await q.admin('/admin/queue/play', { method: 'POST' })).status, 200);
    assert.equal(app.spotify.state.playing, true);
    assert.equal((await q.admin('/admin/queue/seek', { body: { position_ms: 30000 } })).status, 200);
    assert.equal(app.spotify.state.progress, 30000);
    assert.equal((await q.admin('/admin/queue/seek', { body: { position_ms: -1 } })).status, 400);
    const skipRes = await q.admin('/admin/queue/skip', { method: 'POST' });
    assert.equal(skipRes.status, 200, skipRes.text);
    assert.equal(skipRes.body.currently_playing.id, TRACKS[3].id);
    assert.equal((await q.admin('/admin/queue/clear-spotify', { method: 'POST' })).status, 200);
    await add(g, 5);
    assert.equal((await q.admin('/admin/queue/clear', { method: 'POST' })).status, 200);
    const left = await app.db.queryOne(`SELECT COUNT(*)::int AS n FROM queue_items WHERE instance_id = $1 AND status = 'pending'`, [q.id]);
    assert.equal(left.n, 0);
  });

  it('moderates prequeue requests', async () => {
    const q = await app.createQueue({ prequeue_enabled: 'true' });
    const g = await q.guest({ username: 'Sam' });
    const submit = async (i, who = g) => (await who('/prequeue/submit', { body: { track_id: TRACKS[i].id } })).body.prequeue_id;
    const p1 = await submit(1);
    assert.equal((await g('/prequeue/submit', { body: { track_id: TRACKS[1].id } })).status, 409);
    assert.equal((await g('/prequeue/pending')).status, 401);
    const pending = await q.admin('/prequeue/pending');
    assert.equal(pending.body.pending[0].guest_label, 'Sam');
    assert.equal((await q.admin(`/prequeue/approve/${p1}`, { body: { approved_by: 'spoof' } })).status, 200);
    const row = await app.db.queryOne('SELECT approved_by FROM prequeue WHERE id = $1', [p1]);
    assert.notEqual(row.approved_by, 'spoof');
    assert.equal(local((await g('/queue/current')).body).length, 1);
    const p2 = await submit(2);
    assert.equal((await q.admin(`/prequeue/decline/${p2}`, { method: 'POST' })).status, 200);
    const p3 = await submit(3);
    assert.equal((await q.admin(`/prequeue/${p3}/force-cooldown`, { method: 'POST' })).status, 200);
    assert.equal((await q.admin(`/prequeue/${p3}/ban-track`, { method: 'POST' })).status, 200);
    assert.equal((await g('/prequeue/submit', { body: { track_id: TRACKS[3].id } })).status, 403);
    const p4 = await submit(4);
    assert.equal((await q.admin(`/prequeue/${p4}/block-device`, { method: 'POST' })).status, 200);
    assert.equal((await q.admin('/prequeue/pending')).body.pending.length, 0);
  });
});
