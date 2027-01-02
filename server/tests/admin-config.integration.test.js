const { describe, it, before, after } = require('node:test');
const assert = require('node:assert/strict');
const { startPgApp, skip } = require('./helpers/pgApp');

describe('admin configuration, identity and danger zone', { skip }, () => {
  let app;
  before(async () => { app = await startPgApp(); });
  after(async () => { await app?.stop(); });
  const put = (q, body, path = '/config') => q.admin(path, { method: 'PUT', body });

  it('validates config writes before storing any of them', async () => {
    const q = await app.createQueue();
    assert.equal((await q.anon()('/config')).status, 401);
    const bad = await put(q, { cooldown_duration: '10', nope: '1' });
    assert.equal(bad.status, 400);
    assert.equal(bad.body.code, 'unknown_config_key');
    assert.equal((await q.admin('/config/cooldown_duration')).body.value, '300');
    assert.equal((await q.admin('/config/nope')).status, 404);
    assert.equal((await put(q, { cooldown_duration: { a: 1 } })).status, 400);
    assert.equal((await put(q, {}, '/config/ban_explicit')).status, 400);
    assert.equal((await put(q, { value: 'true' }, '/config/ban_explicit')).body.value, 'true');

    const saved = await put(q, { guest_whitelist_enabled: 'true' });
    assert.equal(saved.body.config.require_username, 'true');
    const off = await put(q, { require_username: 'false' });
    assert.equal(off.body.code, 'guest_allowlist_requires_username');
    assert.ok(Array.isArray((await q.admin('/config')).body.vote_bump_preview));
  });

  it('serves a cached public config with the active theme', async () => {
    const q = await app.createQueue({ lyrics_delay_seconds: '9' });
    const g = q.anon();
    const first = await g('/config/public');
    assert.equal(first.body.instance_slug, q.slug);
    assert.equal(first.body.lyrics_delay_seconds, 2.4);
    assert.equal(first.body.admin_panel_url, `http://localhost:3000/${q.slug}/admin`);
    assert.deepEqual(first.body.theme, { enabled: false, colors: null });
    assert.equal(first.headers.get('cache-control'), 'private, max-age=2');
    const again = await g('/config/public', { headers: { 'if-none-match': first.headers.get('etag') } });
    assert.equal(again.status, 304);

    const custom = [{ id: 'mine', name: 'Mine', colors: { dark: { primary: '#123456' } } }];
    assert.equal((await put(q, { theme_enabled: 'true' })).body.code, 'unknown_config_key');
    assert.equal((await put(q, { active_theme: 'mine', custom_themes: JSON.stringify(custom) })).status, 200);
    const themed = await g('/config/public');
    assert.equal(themed.body.theme.enabled, true);
    assert.equal(themed.body.theme.colors.dark.primary, '#123456');
    assert.equal((await put(q, { active_theme: 'spotiqueue' })).status, 200);
    assert.deepEqual((await g('/config/public')).body.theme, { enabled: false, colors: null });
  });

  it('changes the queue slug and drops the old URL', async () => {
    const q = await app.createQueue();
    const other = await app.createQueue();
    await q.config('queue_url', `http://localhost:3000/${q.slug}`);
    const patch = (body) => app.owner(`/api/platform/instances/${q.slug}`, { method: 'PATCH', body });
    assert.equal((await app.client()(`/api/platform/instances/${q.slug}`, { method: 'PATCH', body: { slug: 'x1y' } })).status, 401);
    assert.equal((await patch({ slug: 'bigscreen' })).body.code, 'invalid_slug');
    assert.equal((await patch({ slug: other.slug })).status, 409);
    const moved = await patch({ slug: 'Renamed' });
    assert.equal(moved.body.instance.slug, 'renamed');
    assert.equal((await q.anon()('/config/public')).status, 404);
    const session = await app.owner('/renamed/api/admin/session');
    assert.deepEqual(session.body.instance, { slug: 'renamed', displayName: q.slug, spotifyConnected: true });
    assert.equal((await app.owner('/renamed/api/admin/client-url')).body.url, 'http://localhost:3000/renamed');
    assert.equal((await app.client()('/renamed/api/admin/session')).body.instance, undefined);
    assert.ok(session.body.user.email);
    assert.equal(typeof session.body.user.compactMode, 'boolean');
    const stranger = await app.db.queryOne(
      `INSERT INTO users (email, password_hash, role) VALUES ('stranger@example.com', 'x', 'user') RETURNING id`
    );
    await app.db.query('UPDATE instances SET owner_user_id = $1 WHERE slug = $2', [stranger.id, 'renamed']);
    const denied = await app.owner('/renamed/api/admin/session');
    assert.equal(denied.body.notInstanceOwner, true);
    assert.deepEqual(denied.body.user, { email: session.body.user.email });
  });

  it('requires the slug for danger zone resets', async () => {
    const q = await app.createQueue({ cooldown_duration: '5', active_theme: 'ocean' });
    await q.guest();
    const count = async () => (await app.db.queryOne('SELECT COUNT(*)::int AS c FROM fingerprints WHERE instance_id = $1', [q.id])).c;
    for (const path of ['/admin/reset-settings', '/admin/reset-all-data']) {
      assert.equal((await q.anon()(path, { body: { confirmSlug: q.slug } })).status, 401);
      assert.equal((await q.admin(path, { body: {} })).status, 400);
    }
    assert.equal((await q.admin('/admin/reset-settings', { body: { confirmSlug: q.slug.toUpperCase() } })).status, 200);
    const { config } = (await q.admin('/config')).body;
    assert.equal(config.cooldown_duration, '300');
    assert.equal(config.active_theme, undefined);
    assert.equal(await count(), 1);
    assert.equal((await q.admin('/admin/reset-all-data', { body: { confirmSlug: q.slug } })).status, 200);
    assert.equal(await count(), 0);
  });
});
