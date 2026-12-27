const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');
const express = require('express');
const cookieParser = require('cookie-parser');

process.env.SESSION_SECRET = 'test-secret-test-secret-test-secret';
process.env.ENCRYPTION_KEY = 'test-encryption-key-test-encryption-key';
process.env.PUBLIC_ORIGIN = 'http://192.168.1.20:3000';
process.env.LOG_LEVEL = 'error';

const pool = require('../db/pool');

const instance = { id: 'inst-1', slug: 'party', owner_user_id: 'owner', status: 'active' };
const MINE = 'a'.repeat(32);
const OTHER = 'b'.repeat(32);
const config = { voting_enabled: 'true', prequeue_enabled: 'true', song_requests_enabled: 'true', fingerprinting_enabled: 'true' };
const fingerprints = new Map();
let votes = [];
const pending = { id: 'p1', instance_id: instance.id, fingerprint_id: OTHER, status: 'pending', execute_at: 4102444800 };

function device(id) {
  return {
    id, instance_id: instance.id, guest_identity_id: null, first_seen: 100, last_queue_attempt: 200,
    cooldown_expires: null, status: 'active', username: 'Sam', github_id: 'gh', github_username: 'sam',
    github_avatar: 'x', google_id: null, google_username: null, google_avatar: null, created_at: 100
  };
}

async function fakeQuery(text, params = []) {
  const sql = String(text);
  const rows = (list) => ({ rows: list, rowCount: list.length });
  if (/SELECT value FROM instance_config/.test(sql)) return rows(params[1] in config ? [{ value: config[params[1]] }] : []);
  if (/FROM instances i/.test(sql)) return rows([{ ok: 1 }]);
  if (/FROM instances WHERE id/.test(sql)) return rows([instance]);
  if (/INSERT INTO fingerprints/.test(sql)) {
    fingerprints.set(params[1], { ...device(params[1]), username: params[3] });
    return rows([]);
  }
  if (/FROM fingerprints WHERE instance_id = \$1 AND id = \$2/.test(sql)) {
    return rows(fingerprints.has(params[1]) ? [fingerprints.get(params[1])] : []);
  }
  if (/FROM fingerprints WHERE instance_id = \$1 ORDER/.test(sql)) return rows([...fingerprints.values()]);
  if (/FROM pending_queues WHERE instance_id = \$1 AND id/.test(sql)) return rows([pending]);
  if (/FROM queue_attempts WHERE instance_id = \$1 AND track_id/.test(sql)) return rows([{ ok: 1 }]);
  if (/INSERT INTO votes/.test(sql)) {
    votes.push({ track_id: params[1], fingerprint_id: params[2], direction: params[3] });
    return rows([]);
  }
  if (/SELECT track_id, direction FROM votes/.test(sql)) return rows(votes.filter((v) => v.fingerprint_id === params[1]));
  return rows([]);
}

pool.query = fakeQuery;
pool.queryOne = async (t, p) => (await fakeQuery(t, p)).rows[0] || null;
pool.queryMany = async (t, p) => (await fakeQuery(t, p)).rows;

const { resolveGuestFingerprint } = require('../utils/guestFingerprint');
const { getGuestAuthRequirements } = require('../utils/guest-auth');
const { DEFAULT_INSTANCE_CONFIG } = require('../db');

async function start(t) {
  fingerprints.clear();
  fingerprints.set(MINE, device(MINE));
  fingerprints.set(OTHER, device(OTHER));
  votes = [];
  const app = express();
  app.set('trust proxy', 1);
  app.use(express.json());
  app.use(cookieParser());
  app.use((req, _res, next) => {
    Object.assign(req, { instance, instanceId: instance.id, instanceSlug: instance.slug, session: { userId: 'owner' } });
    next();
  });
  app.use('/fingerprint', require('../routes/fingerprint'));
  app.use('/queue', require('../routes/queue'));
  app.use('/prequeue', require('../routes/prequeue'));
  app.use('/song-lists', require('../routes/song-lists'));
  app.use('/config', require('../routes/config'));
  app.use('/admin', require('../routes/admin'));
  const server = await new Promise((resolve) => {
    const s = app.listen(0, '127.0.0.1', () => resolve(s));
  });
  t.after(() => server.close());
  const base = `http://127.0.0.1:${server.address().port}`;
  return async (url, { method = 'GET', body, cookie, headers = {} } = {}) => {
    const res = await fetch(base + url, {
      method,
      headers: { 'content-type': 'application/json', ...(cookie ? { cookie: `fingerprint_id=${cookie}` } : {}), ...headers },
      body: body ? JSON.stringify(body) : undefined
    });
    return { status: res.status, data: await res.json(), cookies: res.headers.getSetCookie() };
  };
}

test('resolveGuestFingerprint reads only the cookie', () => {
  assert.equal(resolveGuestFingerprint({ cookies: { fingerprint_id: MINE }, body: { fingerprint_id: OTHER }, query: { fingerprint_id: OTHER } }), MINE);
  assert.equal(resolveGuestFingerprint({ cookies: {}, body: { fingerprint_id: OTHER }, query: { fingerprint_id: OTHER } }), null);
  assert.equal(resolveGuestFingerprint({ cookies: { fingerprint_id: { id: MINE } } }), null);
  assert.equal(resolveGuestFingerprint({ cookies: { fingerprint_id: 'x'.repeat(200) } }), null);
});

test('generate sets an HTTP-safe cookie and does not return the id', async (t) => {
  const call = await start(t);
  const res = await call('/fingerprint/generate', { method: 'POST', body: {} });
  assert.equal(res.status, 200);
  assert.equal(res.data.ready, true);
  assert.equal(res.data.fingerprint_id, undefined);
  assert.equal(res.data.requires_guest_local_auth, undefined);
  const [cookie] = res.cookies;
  assert.match(cookie, /^fingerprint_id=[a-f0-9]{32};/);
  assert.match(cookie, /HttpOnly/);
  assert.match(cookie, /SameSite=Lax/);
  assert.doesNotMatch(cookie, /Secure/);

  const https = await call('/fingerprint/generate', { method: 'POST', body: {}, headers: { 'x-forwarded-proto': 'https' } });
  assert.match(https.cookies[0], /Secure/);
});

test('validate uses the cookie and returns only validity', async (t) => {
  const call = await start(t);
  const spoofed = await call('/fingerprint/validate', { method: 'POST', body: { fingerprint_id: OTHER } });
  assert.equal(spoofed.status, 400);
  const ok = await call('/fingerprint/validate', { method: 'POST', cookie: MINE });
  assert.deepEqual(ok.data, { valid: true });
});

test('guest routes ignore body and query fingerprint ids', async (t) => {
  const call = await start(t);
  const posts = ['/queue/add', '/queue/vote', '/queue/cancel/p1', '/queue/confirm/p1', '/prequeue/submit', '/song-lists/guest/request'];
  for (const url of posts) {
    const res = await call(url, { method: 'POST', body: { fingerprint_id: OTHER, track_id: 't1' } });
    assert.equal(res.status, 400, url);
    assert.match(res.data.error, /fingerprint/i, url);
  }
  assert.equal((await call(`/queue/pending/p1?fingerprint_id=${OTHER}`)).status, 400);
  assert.equal((await call(`/queue/pending/p1?fingerprint_id=${OTHER}`, { cookie: MINE })).status, 403);
  assert.equal((await call('/queue/cancel/p1', { method: 'POST', cookie: MINE, body: { fingerprint_id: OTHER } })).status, 403);
});

test('votes belong to the cookie device', async (t) => {
  const call = await start(t);
  const res = await call('/queue/vote', { method: 'POST', cookie: MINE, body: { track_id: 't1', fingerprint_id: OTHER, direction: 1 } });
  assert.equal(res.status, 200);
  assert.equal(votes[0].fingerprint_id, MINE);
  assert.deepEqual((await call('/queue/votes', { cookie: MINE })).data.userVotes, { t1: 1 });
  assert.deepEqual((await call(`/queue/votes?fingerprint_id=${MINE}`, { cookie: OTHER })).data.userVotes, {});
});

test('song requests need a known device', async (t) => {
  const call = await start(t);
  const res = await call('/song-lists/guest/request', { method: 'POST', cookie: 'c'.repeat(32), body: { track_id: 't1' } });
  assert.equal(res.status, 400);
});

test('admin device responses only include fields the UI shows', async (t) => {
  const call = await start(t);
  const list = await call('/admin/devices');
  assert.equal(list.status, 200);
  assert.deepEqual(Object.keys(list.data.devices[0]).sort(), [
    'cooldown_remaining', 'display_id', 'first_seen', 'id', 'is_cooling_down', 'last_queue_attempt', 'status', 'username'
  ]);
  assert.equal(list.data.devices[0].is_cooling_down, false);
  const detail = await call(`/admin/devices/${MINE}`);
  assert.deepEqual(Object.keys(detail.data.device).sort(), ['first_seen', 'id', 'status', 'username']);
});

test('local guest login is removed', async (t) => {
  const call = await start(t);
  assert.equal(fs.existsSync(path.join(__dirname, '../routes/guest-local-auth.js')), false);
  assert.equal(DEFAULT_INSTANCE_CONFIG.some((c) => c.key === 'guest_local_auth_enabled'), false);
  config.guest_local_auth_enabled = 'true';
  t.after(() => delete config.guest_local_auth_enabled);
  assert.equal((await getGuestAuthRequirements({ id: MINE }, instance.id)).authRequired, false);
  assert.equal((await call('/config/public')).data.guest_local_auth_enabled, undefined);
  const entry = await call('/admin/guest-allowlist', { method: 'POST', body: { kind: 'guest_username', value: 'sam' } });
  assert.equal(entry.status, 400);
  const sql = fs.readFileSync(path.join(__dirname, '../db/migrations/004_remove_local_guest_login.sql'), 'utf8');
  assert.match(sql, /DROP COLUMN IF EXISTS password_hash/);
  assert.match(sql, /DROP COLUMN IF EXISTS guest_local_username/);
});
