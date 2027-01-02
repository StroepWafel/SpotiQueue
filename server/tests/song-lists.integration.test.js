const { describe, it, before, after } = require('node:test');
const assert = require('node:assert/strict');
const { startPgApp, skip } = require('./helpers/pgApp');
const { TRACKS } = require('./helpers/fakeSpotify');

describe('song lists', { skip }, () => {
  let app;
  before(async () => { app = await startPgApp(); });
  after(async () => { await app?.stop(); });

  const addTo = (q, list, i) => q.admin('/admin/songs', { body: { list, track_id: TRACKS[i].id } });
  const entries = async (q, list, extra = '') => (await q.admin(`/admin/songs?list=${list}${extra}`)).body;
  const queue = (g, i) => g('/queue/add', { body: { track_id: TRACKS[i].id } });
  const search = async (g) => (await g('/queue/search', { body: { query: 'Song' } })).body.tracks.map((t) => t.id);

  it('manages manual whitelist and blacklist entries', async () => {
    const q = await app.createQueue();
    assert.equal((await q.anon()('/admin/songs')).status, 401);
    assert.equal((await q.admin('/admin/songs', { body: { list: 'allow', track_id: 5 } })).status, 400);
    assert.equal((await q.admin('/admin/songs', { body: { list: 'allow', track_id: 'missing' } })).status, 400);
    assert.equal((await addTo(q, 'allow', 1)).body.success, true);
    assert.equal((await addTo(q, 'allow', 1)).body.success, false);
    assert.equal((await addTo(q, 'deny', 1)).body.success, true);
    await q.admin('/admin/songs/playlists', { body: { list_type: 'deny', playlist_url: 'https://open.spotify.com/playlist/pl1' } });

    const allow = await entries(q, 'allow');
    assert.equal(allow.total, 1);
    assert.equal(allow.entries.length, 1);
    assert.equal(allow.entries[0].manual, true);
    assert.equal(allow.entries[0].in_other_list, true);
    assert.equal((await entries(q, 'deny', '&q=Song%202')).total, 1);

    const check = await q.admin(`/admin/songs/check?track_id=${TRACKS[1].id}`);
    assert.deepEqual([check.body.whitelisted, check.body.banned], [true, true]);
    const found = await q.admin('/admin/songs/search', { body: { query: 'Song 1' } });
    assert.equal(found.body.tracks.find((t) => t.id === TRACKS[1].id).whitelisted, true);

    assert.equal((await q.admin(`/admin/songs/deny/${TRACKS[1].id}`, { method: 'DELETE' })).status, 200);
    assert.equal((await q.admin(`/admin/songs/check?track_id=${TRACKS[1].id}`)).body.banned, false);
    assert.equal((await q.admin(`/admin/songs/other/${TRACKS[1].id}`, { method: 'DELETE' })).status, 404);
  });

  it('enforces both lists on queueing, search and prequeue', async () => {
    const q = await app.createQueue();
    const g = await q.guest();
    await addTo(q, 'deny', 2);
    assert.equal((await queue(g, 2)).body.code, 'track_banned');
    assert.ok(!(await search(g)).includes(TRACKS[2].id));
    await q.config('song_blacklist_enabled', 'false');
    assert.ok((await search(g)).includes(TRACKS[2].id));
    await q.config('song_blacklist_enabled', 'true');

    await addTo(q, 'allow', 3);
    await q.config('song_whitelist_enabled', 'true');
    assert.equal((await q.admin('/admin/songs/whitelist/enabled')).body.enabled, true);
    assert.deepEqual(await search(g), [TRACKS[3].id]);
    assert.equal((await queue(g, 4)).body.code, 'not_whitelisted');
    assert.equal((await queue(g, 3)).status, 200);

    await q.config('prequeue_enabled', 'true');
    const submit = (i) => g('/prequeue/submit', { body: { track_id: TRACKS[i].id } });
    assert.equal((await submit(4)).body.code, 'not_whitelisted');
    await addTo(q, 'allow', 5);
    const pending = (await submit(5)).body.prequeue_id;
    await q.admin(`/admin/songs/allow/${TRACKS[5].id}`, { method: 'DELETE' });
    assert.equal((await q.admin(`/prequeue/approve/${pending}`, { body: {} })).body.code, 'not_whitelisted');
  });

  it('imports, syncs and removes playlist and album sources', async () => {
    const q = await app.createQueue();
    assert.equal((await q.admin('/admin/songs/playlists', { body: { list_type: 'allow' } })).status, 400);
    const imported = await q.admin('/admin/songs/playlists', {
      body: { list_type: 'allow', playlist_id: 'https://open.spotify.com/playlist/pl1?si=x' }
    });
    assert.equal(imported.status, 200);
    assert.equal(imported.body.track_count, 3);
    const id = imported.body.playlist.id;
    const album = await q.admin('/admin/songs/playlists', { body: { list_type: 'deny', playlist_id: 'spotify:album:al1' } });
    assert.equal(album.body.playlist.source_type, 'album');
    assert.equal(album.body.track_count, 2);

    await addTo(q, 'allow', 1);
    const row = (await entries(q, 'allow')).entries.find((e) => e.track_id === TRACKS[1].id);
    assert.equal(row.playlists, 'Fake playlist');
    assert.equal(row.manual, true);

    const albumId = album.body.playlist.id;
    await q.admin(`/admin/songs/playlists/${albumId}/songs/${TRACKS[4].id}`, { method: 'DELETE' });
    assert.equal((await q.admin(`/admin/songs/playlists/${albumId}/songs`)).body.total, 1);
    assert.equal((await q.admin(`/admin/songs/playlists/${albumId}/sync`, { body: {} })).body.track_count, 2);

    assert.equal((await q.admin(`/admin/songs/playlists/${id}`, { method: 'PATCH', body: { auto_push: true } })).body.auto_push, true);
    await app.db.query('UPDATE song_playlists SET last_synced_at = 1 WHERE id = $1', [id]);
    await require('../utils/playlistSync').syncDuePlaylists();
    const listed = (await q.admin('/admin/songs/playlists?list=allow')).body.playlists;
    assert.ok(Number(listed[0].last_synced_at) > 1);
    assert.equal(listed[0].song_count, 3);

    assert.equal((await q.admin('/admin/songs/playlists/nope/sync', { body: {} })).status, 404);
    assert.equal((await q.admin(`/admin/songs/playlists/${id}`, { method: 'DELETE' })).status, 200);
    assert.deepEqual((await entries(q, 'allow')).entries.map((e) => e.track_id), [TRACKS[1].id]);
  });

  it('shares only visible lists with guests', async () => {
    const q = await app.createQueue();
    const g = await q.guest();
    await addTo(q, 'allow', 1);
    await addTo(q, 'allow', 2);
    assert.equal((await g('/songs')).body.code, 'song_lists_hidden');
    await q.config('song_whitelist_visible', 'true');
    const page = (await g('/songs?list=allow&limit=1')).body;
    assert.equal(page.total, 2);
    assert.equal(page.has_more, true);
    assert.equal(page.entries[0].manual, undefined);
    assert.equal((await g('/songs?list=deny')).body.code, 'song_list_hidden');
    const cfg = (await g('/config/public')).body;
    assert.equal(cfg.song_lists_visible, true);
    assert.equal(cfg.song_blacklist_visible, false);
  });

  it('takes, approves and denies guest song requests', async () => {
    const q = await app.createQueue({ require_username: 'true' });
    const g = await q.guest({ username: 'Sam' });
    const request = (i) => g('/songs/requests', { body: { track_id: TRACKS[i].id } });
    assert.equal((await request(6)).body.code, 'requests_disabled');
    await q.config('song_requests_enabled', 'true');
    assert.equal((await g('/songs/search', { body: {} })).status, 400);
    assert.ok((await g('/songs/search', { body: { query: 'Song' } })).body.tracks.length > 0);
    assert.equal((await request(6)).status, 200);
    assert.equal((await request(6)).status, 409);
    assert.equal((await request(7)).status, 200);
    assert.equal((await q.anon()('/songs/requests', { body: { track_id: TRACKS[8].id } })).status, 200);
    assert.equal((await q.admin('/admin/pending-counts')).body.guest_song_requests, 3);

    await addTo(q, 'deny', 6);
    const list = (await q.admin('/admin/songs/requests')).body.requests;
    const byTrack = (i) => list.find((r) => r.track_id === TRACKS[i].id);
    assert.equal(byTrack(6).requested_by, 'Sam');
    assert.equal((await q.admin(`/admin/songs/requests/${byTrack(6).id}/approve`, { body: {} })).status, 200);
    assert.equal((await q.admin(`/admin/songs/requests/${byTrack(6).id}/approve`, { body: {} })).status, 400);
    assert.equal((await q.admin(`/admin/songs/requests/${byTrack(7).id}/deny`, { body: {} })).status, 200);
    assert.equal((await q.admin('/admin/songs/requests/bad/deny', { body: {} })).status, 404);
    const allowed = (await entries(q, 'allow')).entries[0];
    assert.equal(allowed.track_id, TRACKS[6].id);
    assert.equal(allowed.request, true);
    assert.equal(allowed.in_other_list, false);
  });
});
