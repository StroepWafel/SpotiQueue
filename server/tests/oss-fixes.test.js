const test = require('node:test');
const assert = require('node:assert/strict');
const express = require('express');
const session = require('express-session');
const cookieParser = require('cookie-parser');
const axios = require('axios');

process.env.SESSION_SECRET = 'test-secret-test-secret-test-secret';
process.env.ENCRYPTION_KEY = 'test-encryption-key-test-encryption-key';
process.env.PUBLIC_ORIGIN = 'http://localhost:3000';
process.env.LOG_LEVEL = 'error';
process.env.GOOGLE_CLIENT_ID = 'google-id';
process.env.GOOGLE_CLIENT_SECRET = 'google-secret';
process.env.GITHUB_CLIENT_ID = 'github-id';
process.env.GITHUB_CLIENT_SECRET = 'github-secret';

const pool = require('../db/pool');
const { encrypt } = require('../utils/encryption');

const instance = { id: 'inst-1', slug: 'party', owner_user_id: 'owner', status: 'active' };
const owner = { id: 'owner', email: 'admin@example.org', role: 'platform_admin' };
const states = new Map();
const fingerprints = [];
const settings = new Map();

async function fakeQuery(text, params = []) {
  const sql = String(text);
  const rows = (list) => ({ rows: list, rowCount: list.length });
  if (/INSERT INTO oauth_states/.test(sql)) {
    const [state, provider, flow, instance_id, return_to, fingerprint_id, remember, redirect_uri, binder_token_hash] = params;
    states.set(state, { state, provider, flow, instance_id, return_to, fingerprint_id, remember, redirect_uri, binder_token_hash });
    return rows([]);
  }
  if (/DELETE FROM oauth_states\s+WHERE state/.test(sql)) {
    const row = states.get(params[0]);
    if (!row || row.provider !== params[1]) return rows([]);
    states.delete(params[0]);
    return rows([row]);
  }
  if (/FROM users WHERE id/.test(sql) || /FROM users WHERE email/.test(sql)) return rows([owner]);
  if (/FROM instances WHERE id/.test(sql)) return rows([instance]);
  if (/FROM instances i/.test(sql)) return rows([{ ok: 1 }]);
  if (/INSERT INTO guest_identities/.test(sql)) return rows([{ id: 'guest-1' }]);
  if (/INSERT INTO fingerprints/.test(sql)) {
    fingerprints.push({ sql, params });
    return rows([]);
  }
  if (/SELECT value FROM platform_settings/.test(sql)) {
    return rows(settings.has(params[0]) ? [{ value: settings.get(params[0]) }] : []);
  }
  if (/INSERT INTO platform_settings/.test(sql)) {
    settings.set(params[0], params[1]);
    return rows([]);
  }
  return rows([]);
}

pool.query = fakeQuery;
pool.queryOne = async (t, p) => (await fakeQuery(t, p)).rows[0] || null;
pool.queryMany = async (t, p) => (await fakeQuery(t, p)).rows;

const queueRouter = require('../routes/queue');
const adminRouter = require('../routes/admin');
const platformAuth = require('../routes/platform-auth');
const callbacks = require('../routes/oauth-callbacks');
const { clearTokenCache } = require('../utils/spotify');

async function start(t) {
  const app = express();
  app.use(express.json());
  app.use(cookieParser());
  app.use(session({ secret: 'x', resave: false, saveUninitialized: false }));
  app.use('/api/platform', platformAuth);
  app.use('/api/oauth', callbacks);
  app.use('/party/api', (req, _res, next) => {
    Object.assign(req, { instance, instanceId: instance.id, instanceSlug: instance.slug });
    next();
  });
  app.use('/party/api/queue', queueRouter);
  app.use('/party/api/github', require('../routes/github-auth'));
  app.use('/party/api/google', require('../routes/google-auth'));
  app.use('/party/api/admin', (req, _res, next) => { req.session.userId = 'owner'; next(); }, adminRouter);
  const server = await new Promise((resolve) => {
    const s = app.listen(0, '127.0.0.1', () => resolve(s));
  });
  t.after(() => server.close());
  const base = `http://127.0.0.1:${server.address().port}`;
  const jar = new Map();
  const call = async (path, { method = 'GET', body, cookies = true, fingerprint } = {}) => {
    const pairs = cookies ? [...jar].map(([k, v]) => `${k}=${v}`) : [];
    if (fingerprint) pairs.push(`fingerprint_id=${fingerprint}`);
    const cookie = pairs.join('; ');
    const res = await fetch(base + path, {
      method,
      redirect: 'manual',
      headers: { 'content-type': 'application/json', cookie },
      body: body ? JSON.stringify(body) : undefined
    });
    for (const raw of res.headers.getSetCookie()) {
      const [pair] = raw.split(';');
      const i = pair.indexOf('=');
      if (pair.slice(i + 1)) jar.set(pair.slice(0, i), pair.slice(i + 1));
      else jar.delete(pair.slice(0, i));
    }
    const text = await res.text();
    let json = null;
    try { json = JSON.parse(text); } catch { /* redirect or text */ }
    return { status: res.status, body: json, location: res.headers.get('location') };
  };
  return call;
}

function mockAxios(t, { post, get }) {
  const original = { post: axios.post, get: axios.get };
  axios.post = post;
  axios.get = get;
  t.after(() => Object.assign(axios, original));
}

test('queue/current reports Spotify setup problems without failing', async (t) => {
  const call = await start(t);
  let tokenCalls = 0;
  mockAxios(t, {
    post: async () => {
      tokenCalls += 1;
      const err = new Error('Request failed with status code 400');
      err.isAxiosError = true;
      err.response = { status: 400, data: { error: 'invalid_client' } };
      throw err;
    },
    get: async () => assert.fail('player should not be called')
  });

  let res = await call('/party/api/queue/current');
  assert.equal(res.status, 200);
  assert.equal(res.body.spotify.state, 'not_configured');
  assert.deepEqual(res.body.queue, []);

  owner.spotify_client_id = 'client';
  owner.spotify_client_secret_enc = encrypt('secret');
  res = await call('/party/api/queue/current');
  assert.equal(res.body.spotify.state, 'not_connected');

  instance.spotify_refresh_token_enc = encrypt('refresh');
  res = await call('/party/api/queue/current');
  assert.equal(res.status, 200);
  assert.equal(res.body.spotify.available, false);
  assert.equal(res.body.spotify.state, 'invalid_credentials');
  await call('/party/api/queue/current');
  assert.equal(tokenCalls, 1, 'repeated polls reuse the recent failure');

  res = await call('/party/api/queue/search', { method: 'POST', body: { query: 'song' }, fingerprint: 'a'.repeat(32) });
  assert.equal(res.status, 503);

  clearTokenCache(instance.id);
  require('../utils/localQueue').resetSpotifyTailCache(instance.id);
  queueRouter.invalidateQueueCache(instance.id);
  axios.post = async () => ({ data: { access_token: 'token', expires_in: 3600 } });
  axios.get = async () => ({ status: 200, data: { currently_playing: null, queue: [] } });
  res = await call('/party/api/queue/current');
  assert.deepEqual(res.body.spotify, { available: true, state: 'ready', message: null });
});

for (const provider of ['google', 'github']) {
  test(`${provider} uses one shared callback for guests and the account`, async (t) => {
    const expected = `http://localhost:3000/api/oauth/${provider}/callback`;
    const exchanges = [];
    mockAxios(t, {
      post: async (_url, body) => {
        exchanges.push(body instanceof URLSearchParams ? body.get('redirect_uri') : body.redirect_uri);
        return { data: { access_token: 'token' } };
      },
      get: async (url) => {
        if (url.endsWith('/emails')) return { data: [{ email: owner.email, primary: true, verified: true }] };
        return { data: { id: 42, login: 'octo', email: owner.email, verified_email: true } };
      }
    });

    const guest = await start(t);
    const begin = async (call, path) => {
      const url = new URL((await call(path)).body.authUrl);
      assert.equal(url.searchParams.get('redirect_uri'), expected);
      return url.searchParams.get('state');
    };

    let state = await begin(guest, `/party/api/${provider}/login`);
    let res = await guest(`/api/oauth/${provider}/callback?code=abc&state=${state}`);
    assert.equal(res.location, `http://localhost:3000/party?${provider}_auth=success`);
    assert.match(fingerprints.at(-1).sql, new RegExp(`${provider}_id`));
    assert.equal(fingerprints.at(-1).params[1], instance.id);
    assert.equal(fingerprints.at(-1).params[2], 'guest-1');

    res = await guest(`/api/oauth/${provider}/callback?code=abc&state=${state}`);
    assert.equal(res.status, 403, 'state is single use');

    state = await begin(guest, `/party/api/${provider}/login`);
    res = await guest(`/api/oauth/${provider}/callback?code=abc&state=${state}`, { cookies: false });
    assert.equal(res.status, 403, 'state is bound to the browser');

    const account = await start(t);
    state = await begin(account, `/api/platform/${provider}/login?remember=1`);
    res = await account(`/api/oauth/${provider}/callback?code=abc&state=${state}`);
    assert.equal(res.location, 'http://localhost:3000/account/dashboard');
    assert.deepEqual(exchanges, [expected, expected]);
  });
}

test('admin host settings only accept settings that apply', async (t) => {
  const call = await start(t);
  let res = await call('/party/api/admin/host');
  assert.equal(res.status, 200);
  assert.equal(res.body.integrations.google, true);
  assert.equal(res.body.runtime.publicOrigin, 'http://localhost:3000');

  res = await call('/party/api/admin/host', { method: 'PUT', body: { session_remember_days: '14' } });
  assert.equal(res.body.settings.session_remember_days, '14');

  res = await call('/party/api/admin/host', { method: 'PUT', body: { session_remember_days: '0' } });
  assert.equal(res.status, 400);
  assert.equal(res.body.field, 'session_remember_days');

  res = await call('/party/api/admin/host', { method: 'PUT', body: { DB_PATH: 'x' } });
  assert.equal(res.status, 400);
});
