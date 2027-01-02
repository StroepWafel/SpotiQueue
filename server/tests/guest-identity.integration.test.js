const { describe, it, before, after, beforeEach } = require('node:test');
const assert = require('node:assert/strict');
const { startPgApp, skip } = require('./helpers/pgApp');
const { TRACKS } = require('./helpers/fakeSpotify');
const { installFakeOAuth, signIn } = require('./helpers/fakeOAuth');

describe('guest identity, OAuth and allowlist', { skip }, () => {
  let app;
  let oauth;
  let defaults;
  before(async () => {
    for (const p of ['GOOGLE', 'GITHUB', 'DISCORD']) {
      process.env[`${p}_CLIENT_ID`] = `${p}-id`;
      process.env[`${p}_CLIENT_SECRET`] = `${p}-secret`;
    }
    app = await startPgApp();
    oauth = installFakeOAuth(app.spotify);
    defaults = structuredClone(oauth.profiles);
  });
  after(async () => { await app?.stop(); });
  beforeEach(async () => {
    Object.assign(oauth.profiles, structuredClone(defaults));
    await app.db.query('DELETE FROM guest_identities');
  });

  const gen = async (g, body = {}) => (await g('/fingerprint/generate', { body })).body;
  const search = (g) => g('/queue/search', { body: { query: 'Song' } });
  const fp = (g) => g.jar.get('fingerprint_id');

  it('validates and stores the display name', async () => {
    const q = await app.createQueue({ require_username: 'true' });
    const g = await q.guest();
    assert.equal((await gen(g)).requires_username, true);
    assert.equal((await g('/fingerprint/validate', { body: {} })).body.requires_username, true);
    assert.equal((await g('/fingerprint/generate', { body: { username: 42 } })).status, 400);
    assert.equal((await g('/fingerprint/generate', { body: { username: 'x'.repeat(51) } })).status, 400);
    const saved = await gen(g, { username: '  Sam  ' });
    assert.equal(saved.username, 'Sam');
    assert.equal(saved.requires_username, false);
    assert.equal((await gen(g, { username: 'Other' })).username, 'Sam');
  });

  it('rejects blocked devices and reports cooldowns', async () => {
    const q = await app.createQueue({ fingerprinting_enabled: 'true' });
    const g = await q.guest();
    const now = Math.floor(Date.now() / 1000);
    await app.db.query('UPDATE fingerprints SET cooldown_expires = $2 WHERE id = $1', [fp(g), now + 60]);
    const cool = await g('/fingerprint/validate', { body: {} });
    assert.equal(cool.status, 429);
    assert.ok(cool.body.cooldown_remaining > 0);
    await q.admin(`/admin/devices/${fp(g)}/block`, { body: {} });
    assert.equal((await g('/fingerprint/generate', { body: {} })).status, 403);
    assert.equal((await g('/fingerprint/validate', { body: {} })).status, 403);
  });

  it('validates guest auth modes', async () => {
    const q = await app.createQueue();
    const bad = await q.admin('/config/require_discord_auth', { method: 'PUT', body: { value: 'maybe' } });
    assert.equal(bad.status, 400);
    assert.equal(bad.body.code, 'invalid_guest_auth_mode');
    const bulk = await q.admin('/config', { method: 'PUT', body: { require_google_auth: 'nope' } });
    assert.equal(bulk.body.code, 'invalid_guest_auth_mode');
    assert.equal((await q.admin('/config/require_discord_auth', { method: 'PUT', body: { value: 'supplementary' } })).status, 200);
  });

  it('merges several required providers onto one identity', async () => {
    const q = await app.createQueue({ require_google_auth: 'required', require_discord_auth: 'required', require_username: 'true' });
    const g = await q.guest();
    const first = fp(g);
    let state = await gen(g);
    assert.equal(state.requires_google_auth, true);
    assert.equal(state.requires_discord_auth, true);
    assert.equal(state.requires_username, false);
    const denied = await search(g);
    assert.equal(denied.status, 401);
    assert.equal(denied.body.error, 'Google and Discord authentication required.');

    let r = await signIn(g, 'google');
    assert.equal(r.location, `http://localhost:3000/${q.slug}?google_auth=success`);
    assert.notEqual(fp(g), first);
    state = await gen(g);
    assert.equal(state.requires_google_auth, false);
    assert.equal(state.requires_discord_auth, true);
    assert.equal(state.username, 'guest@example.org');

    r = await signIn(g, 'discord');
    assert.equal(r.location, `http://localhost:3000/${q.slug}?discord_auth=success`);
    state = await gen(g);
    assert.equal(state.guest_authenticated, true);
    assert.equal((await search(g)).status, 200);

    const rows = await app.db.queryMany('SELECT * FROM guest_identities');
    assert.equal(rows.length, 1);
    assert.equal(rows[0].verified_email, 'guest@example.org');
    assert.equal(rows[0].discord_username, 'Disco');
    assert.ok(rows[0].discord_refresh_token_enc && rows[0].discord_refresh_token_enc !== 'refresh-2');

    const status = (await g('/discord/status')).body;
    assert.equal(status.linked, true);
    assert.match(status.guest.discord_avatar, /cdn\.discordapp\.com\/avatars\/80351110224678912\/abc\.png/);

    await g('/discord/unlink', { body: {} });
    assert.equal((await g('/discord/status')).body.linked, false);
    assert.ok(g.jar.get('spotiqueue_guest_id'));
    await g('/google/unlink', { body: {} });
    assert.equal(g.jar.get('spotiqueue_guest_id'), undefined);
    assert.equal((await search(g)).status, 401);
  });

  it('accepts one provider from the supplementary tier', async () => {
    const q = await app.createQueue({ require_github_auth: 'supplementary', require_discord_auth: 'supplementary' });
    const g = await q.guest();
    const state = await gen(g);
    assert.equal(state.requires_supplementary_choice, true);
    assert.equal(state.optional_github_auth, true);
    assert.equal(state.optional_discord_auth, true);
    assert.equal((await search(g)).body.error, 'Sign in with at least one optional provider to continue.');
    await signIn(g, 'github');
    assert.equal((await gen(g)).guest_authenticated, true);
    assert.equal((await app.db.queryOne('SELECT verified_email FROM guest_identities')).verified_email, 'octo@example.org');
  });

  it('reports OAuth failures', async () => {
    const q = await app.createQueue();
    const g = await q.guest();
    oauth.profiles.google.verified_email = false;
    assert.match((await signIn(g, 'google')).location, /error=google_auth_failed$/);
    assert.match((await signIn(g, 'github', 'bad')).location, /error=github_token_failed$/);
    assert.match((await signIn(g, 'discord', 'bad')).location, /error=discord_token_failed$/);
  });

  it('refreshes a stale Discord profile', async () => {
    const q = await app.createQueue();
    const g = await q.guest();
    await signIn(g, 'discord');
    await app.db.query(`UPDATE guest_identities SET discord_avatar_refreshed_at = NOW() - INTERVAL '8 days'`);
    oauth.profiles.discord.global_name = 'Renamed';
    assert.equal((await g('/discord/status')).body.guest.discord_username, 'Renamed');
    const row = await app.db.queryOne('SELECT discord_username FROM fingerprints WHERE id = $1', [fp(g)]);
    assert.equal(row.discord_username, 'Renamed');
  });

  it('uses a redirect URI override', async () => {
    const q = await app.createQueue();
    const settings = '/api/platform/account/settings/platform';
    assert.equal((await app.owner(settings, { method: 'PATCH', body: { discord_redirect_uri: 'nope' } })).status, 400);
    const uri = 'https://queue.example.org/api/oauth/discord/callback';
    assert.equal((await app.owner(settings, { method: 'PATCH', body: { discord_redirect_uri: uri } })).status, 200);
    try {
      assert.equal((await app.owner(settings)).body.runtime.oauthRedirectUris.discord, uri);
      const start = await q.anon()('/discord/login');
      assert.equal(new URL(start.body.authUrl).searchParams.get('redirect_uri'), uri);
    } finally {
      await app.owner(settings, { method: 'PATCH', body: { discord_redirect_uri: '' } });
    }
  });

  it('gates invite-only queues and handles access requests', async () => {
    const q = await app.createQueue({ voting_enabled: 'true' });
    const g = await q.guest({ username: 'Sam' });
    assert.equal((await g('/fingerprint/whitelist-request', { body: {} })).status, 400);
    await q.admin('/config/guest_whitelist_enabled', { method: 'PUT', body: { value: 'true' } });
    assert.equal((await q.admin('/config')).body.config.require_username, 'true');
    const off = await q.admin('/config/require_username', { method: 'PUT', body: { value: 'false' } });
    assert.equal(off.body.code, 'guest_allowlist_requires_username');

    assert.equal((await gen(g)).guest_whitelist_blocked_reason, 'not_allowlisted');
    for (const path of ['/queue/search', '/queue/add', '/queue/vote']) {
      const r = await g(path, { body: { query: 'Song', track_id: TRACKS[1].id, direction: 1 } });
      assert.equal(r.status, 403, path);
      assert.equal(r.body.code, 'guest_not_allowlisted');
    }

    await q.config('prequeue_enabled', 'true');
    assert.equal((await g('/prequeue/submit', { body: { track_id: TRACKS[1].id } })).body.code, 'guest_not_allowlisted');
    await q.config('prequeue_enabled', 'false');

    const req1 = await g('/fingerprint/whitelist-request', { body: { message: ' Table 4 ' } });
    assert.equal(req1.body.already_pending, false);
    assert.equal((await g('/fingerprint/whitelist-request', { body: {} })).body.already_pending, true);
    assert.equal((await gen(g)).guest_whitelist_request_pending, true);
    assert.equal((await q.admin('/admin/pending-counts')).body.guest_whitelist_requests, 1);

    let [pending] = (await q.admin('/admin/guest-whitelist/requests')).body.requests;
    assert.equal(pending.message, 'Table 4');
    assert.equal(pending.label, 'Sam');
    assert.equal((await q.admin(`/admin/guest-whitelist/requests/${pending.id}/deny`, { body: {} })).status, 200);
    assert.equal((await q.admin(`/admin/guest-whitelist/requests/${pending.id}/deny`, { body: {} })).status, 404);

    await g('/fingerprint/whitelist-request', { body: {} });
    [pending] = (await q.admin('/admin/guest-whitelist/requests')).body.requests;
    const approved = await q.admin(`/admin/guest-whitelist/requests/${pending.id}/approve`, { body: {} });
    assert.equal(approved.body.entries[0].fingerprint_id, fp(g));
    assert.equal((await gen(g)).guest_allowlisted, true);
    assert.equal((await search(g)).status, 200);
    assert.equal((await g('/fingerprint/whitelist-request', { body: {} })).status, 400);

    const entry = approved.body.entries[0];
    assert.equal((await q.admin(`/admin/guest-whitelist/${entry.id}`, { method: 'DELETE' })).body.entries.length, 0);
    assert.equal((await q.admin('/admin/guest-whitelist/not-a-uuid', { method: 'DELETE' })).status, 404);
  });

  it('adds allowlist entries by device and email', async () => {
    const q = await app.createQueue({ guest_whitelist_enabled: 'true' });
    const g = await q.guest({ username: 'Alex' });
    const post = (body) => q.admin('/admin/guest-whitelist', { body });
    assert.equal((await post({})).status, 400);
    assert.equal((await post({ fingerprint_id: 'missing' })).status, 404);
    assert.equal((await post({ guest_identity_id: 'nope' })).status, 404);
    assert.equal((await post({ email: 'bad' })).status, 400);
    assert.equal((await post({ email: 'guest@example.org' })).status, 400);

    assert.equal((await q.admin(`/admin/devices/${fp(g)}/allowlist`, { body: {} })).status, 200);
    assert.equal((await q.admin(`/admin/devices/${fp(g)}/allowlist`, { body: {} })).status, 409);
    assert.equal((await q.admin(`/admin/devices/${fp(g)}/allowlist`, { method: 'DELETE' })).status, 200);
    assert.equal((await q.admin(`/admin/devices/${fp(g)}/allowlist`, { method: 'DELETE' })).status, 404);

    await q.config('require_google_auth', 'required');
    assert.equal((await q.admin('/admin/guest-whitelist')).body.oauth_required, true);
    assert.equal((await post({ email: 'Guest@Example.org' })).status, 200);
    assert.equal((await post({ email: 'guest@example.org' })).status, 409);
    await signIn(g, 'google');
    assert.equal((await gen(g)).guest_allowlisted, true);
    const [entry] = (await q.admin('/admin/guest-whitelist')).body.entries;
    assert.equal(entry.fingerprint_id, fp(g));
    assert.equal(entry.allowed_google_id, 'g-1');
    assert.ok(entry.guest_identity_id);
  });

  it('sorts devices and resets cooldowns across Discord devices', async () => {
    const q = await app.createQueue();
    const a = await q.guest();
    const b = await q.guest();
    await signIn(a, 'discord');
    await signIn(b, 'discord');
    const now = Math.floor(Date.now() / 1000);
    await app.db.query('UPDATE fingerprints SET cooldown_expires = $2 WHERE instance_id = $1', [q.id, now + 100]);
    const asc = (await q.admin('/admin/devices?sort=id&order=asc')).body.devices.map((d) => d.id);
    assert.deepEqual(asc, [...asc].sort());
    await q.admin(`/admin/devices/${fp(a)}/reset-cooldown`, { body: {} });
    const other = await app.db.queryOne('SELECT cooldown_expires FROM fingerprints WHERE id = $1', [fp(b)]);
    assert.equal(other.cooldown_expires, null);
    assert.equal((await q.admin(`/admin/devices/${fp(a)}?limit=-5`)).status, 200);
    assert.equal((await q.anon()('/admin/devices')).status, 401);
  });
});
