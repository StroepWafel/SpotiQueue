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
    for (const f of FILES.filter((f) => f < file)) await apply(f);
    const one = async (sql, params) => (await db.query(sql, params)).rows[0];
    const user = await one(`INSERT INTO users (email) VALUES ('a@b.c') RETURNING id`);
    const inst = await one(`INSERT INTO instances (slug, owner_user_id) VALUES ('party', $1) RETURNING id`, [user.id]);
    return { db, id: inst.id, one, apply: () => apply(file) };
  }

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
