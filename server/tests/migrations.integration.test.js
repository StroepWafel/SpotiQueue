const { describe, it, before, after } = require('node:test');
const assert = require('node:assert/strict');
const crypto = require('crypto');
const fs = require('fs');
const path = require('path');
const { Client } = require('pg');

const ADMIN_URL = process.env.TEST_DATABASE_URL || '';
const DIR = path.join(__dirname, '../db/migrations');
const FILES = fs.readdirSync(DIR).filter((f) => f.endsWith('.sql')).sort();

describe('migrations keep existing data', { skip: ADMIN_URL ? false : 'Set TEST_DATABASE_URL to run PostgreSQL integration tests' }, () => {
  let admin;
  const created = [];
  before(async () => {
    admin = new Client({ connectionString: ADMIN_URL });
    await admin.connect();
  });
  after(async () => {
    for (const name of created) await admin.query(`DROP DATABASE IF EXISTS ${name} WITH (FORCE)`);
    await admin.end();
  });

  async function upTo(file) {
    const name = `sq_mig_${crypto.randomBytes(6).toString('hex')}`;
    await admin.query(`CREATE DATABASE ${name}`);
    created.push(name);
    const url = new URL(ADMIN_URL);
    url.pathname = `/${name}`;
    const db = new Client({ connectionString: url.toString() });
    await db.connect();
    const apply = (f) => db.query(fs.readFileSync(path.join(DIR, f), 'utf8'));
    await db.query('CREATE TABLE schema_migrations (name TEXT PRIMARY KEY, applied_at TIMESTAMPTZ NOT NULL DEFAULT NOW())');
    for (const f of FILES.filter((f) => f < file)) await apply(f);
    const one = async (sql, params) => (await db.query(sql, params)).rows[0];
    const user = await one(`INSERT INTO users (email) VALUES ('a@b.c') RETURNING id`);
    const inst = await one(`INSERT INTO instances (slug, owner_user_id) VALUES ('party', $1) RETURNING id`, [user.id]);
    return { db, id: inst.id, userId: user.id, one, apply: () => apply(file) };
  }

  it('011 moves the acknowledged release onto the user', async () => {
    const m = await upTo('011_release_notes.sql');
    try {
      await m.db.query(`INSERT INTO user_settings (user_id, key, value) VALUES ($1, 'acknowledged_release_tag', 'v1.2.0')`, [m.userId]);
      await m.apply();
      assert.equal((await m.one('SELECT last_seen_release_notes_version AS v FROM users WHERE id = $1', [m.userId])).v, 'v1.2.0');
      assert.equal((await m.one(`SELECT COUNT(*)::int AS n FROM user_settings WHERE key = 'acknowledged_release_tag'`)).n, 0);
    } finally {
      await m.db.end();
    }
  });

  it('010 moves shared Spotify credentials onto the admin account', async () => {
    const m = await upTo('010_account_security.sql');
    await m.db.query(`INSERT INTO platform_settings (key, value) VALUES ('spotify_client_id', 'cid'), ('spotify_client_secret', 'enc'), ('spotify_require_byo', 'false')`);
    await m.db.query(`INSERT INTO user_settings (user_id, key, value) VALUES ($1, 'custom_env_json', '{}')`, [m.userId]);
    await m.apply();
    const user = await m.one('SELECT spotify_client_id, spotify_client_secret_enc FROM users WHERE id = $1', [m.userId]);
    assert.deepEqual(user, { spotify_client_id: 'cid', spotify_client_secret_enc: 'enc' });
    assert.equal((await m.one(`SELECT COUNT(*)::int AS n FROM platform_settings WHERE key LIKE 'spotify_%'`)).n, 0);
    assert.equal((await m.one(`SELECT COUNT(*)::int AS n FROM user_settings WHERE key = 'custom_env_json'`)).n, 0);
    await m.db.end();
  });

  it('008 moves named song lists into the whitelist and blacklist', async () => {
    const { db, id, one, apply } = await upTo('008_song_lists.sql');
    try {
      const list = async (type) => (await one(`INSERT INTO song_playlists (instance_id, list_type, name) VALUES ($1, $2, 'x') RETURNING id`, [id, type])).id;
      const track = (pl, t) => db.query(`INSERT INTO song_playlist_tracks (playlist_id, track_id, track_name) VALUES ($1, $2, 'Name')`, [pl, t]);
      await track(await list('whitelist'), 't1');
      await track(await list('whitelist'), 't1');
      await track(await list('blacklist'), 't2');
      await db.query(`INSERT INTO song_list_requests (instance_id, fingerprint_id, track_id, status) VALUES ($1, 'fp', 't3', 'declined')`, [id]);
      await db.query(`INSERT INTO instance_config (instance_id, key, value) VALUES ($1, 'song_lists_visible', 'true'), ($1, 'song_whitelist_visible', 'false')`, [id]);
      await apply();
      assert.equal((await one('SELECT COUNT(*)::int AS c FROM whitelisted_tracks')).c, 1);
      assert.equal((await one('SELECT track_id, source FROM banned_tracks')).source, 'manual');
      assert.equal((await one('SELECT status FROM guest_song_requests')).status, 'denied');
      assert.equal((await one(`SELECT value FROM instance_config WHERE key = 'song_whitelist_visible'`)).value, 'true');
    } finally {
      await db.end();
    }
  });

  it('012 keeps earlier bans enforced', async () => {
    const { db, id, userId, one, apply } = await upTo('008_song_lists.sql');
    try {
      const other = (await one(`INSERT INTO instances (slug, owner_user_id) VALUES ('other', $1) RETURNING id`, [userId])).id;
      for (const inst of [id, other]) {
        await db.query(`INSERT INTO instance_config (instance_id, key, value) VALUES ($1, 'song_blacklist_enabled', 'false')`, [inst]);
      }
      await db.query(`INSERT INTO banned_tracks (instance_id, track_id) VALUES ($1, 't1')`, [id]);
      const list = await one(`INSERT INTO song_playlists (instance_id, list_type, name) VALUES ($1, 'blacklist', 'x') RETURNING id`, [other]);
      await db.query(`INSERT INTO song_playlist_tracks (playlist_id, track_id, track_name) VALUES ($1, 't2', 'Name')`, [list.id]);
      await apply();
      await db.query(`INSERT INTO schema_migrations (name) VALUES ('008_song_lists.sql')`);
      for (const file of FILES.filter((f) => f > '008_song_lists.sql')) await db.query(fs.readFileSync(path.join(DIR, file), 'utf8'));
      const value = async (inst) => (await one(`SELECT value FROM instance_config WHERE instance_id = $1 AND key = 'song_blacklist_enabled'`, [inst])).value;
      assert.equal(await value(id), 'true');
      assert.equal(await value(other), 'false');
    } finally {
      await db.end();
    }
  });

  it('013 keeps the look of queues whose theme was off', async () => {
    const { db, id, userId, one, apply } = await upTo('013_queue_theme_selection.sql');
    try {
      const queue = async (slug) => (await one('INSERT INTO instances (slug, owner_user_id) VALUES ($1, $2) RETURNING id', [slug, userId])).id;
      const set = (inst, key, value) => db.query('INSERT INTO instance_config (instance_id, key, value) VALUES ($1, $2, $3)', [inst, key, value]);
      const off = await queue('off');
      const unset = await queue('unset');
      await set(id, 'theme_enabled', 'true');
      await set(id, 'active_theme', 'ocean');
      await set(off, 'theme_enabled', 'false');
      await set(off, 'active_theme', 'sunset');
      await set(off, 'custom_themes', '[]');
      await set(unset, 'active_theme', 'berry');
      await apply();
      const config = async (inst) => Object.fromEntries((await db.query('SELECT key, value FROM instance_config WHERE instance_id = $1', [inst])).rows.map((r) => [r.key, r.value]));
      assert.deepEqual(await config(id), { active_theme: 'ocean' });
      assert.deepEqual(await config(off), { active_theme: 'spotiqueue', custom_themes: '[]' });
      assert.deepEqual(await config(unset), { active_theme: 'spotiqueue' });
    } finally {
      await db.end();
    }
  });

  it('009 moves the old theme preset and drops retired keys', async () => {
    const { db, id, apply } = await upTo('009_queue_themes.sql');
    try {
      await db.query(`INSERT INTO instance_config (instance_id, key, value) VALUES ($1, 'queue_theme_preset', 'ocean'), ($1, 'admin_panel_url', '/x')`, [id]);
      await apply();
      const { rows } = await db.query('SELECT key, value FROM instance_config ORDER BY key');
      assert.deepEqual(rows, [{ key: 'active_theme', value: 'ocean' }, { key: 'theme_enabled', value: 'true' }]);
    } finally {
      await db.end();
    }
  });
});
