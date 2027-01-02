/**
 * Runs the OSS app against a throwaway PostgreSQL database.
 * Set TEST_DATABASE_URL to a server where the user may create databases.
 */
const crypto = require('crypto');
const { Client } = require('pg');
const { installFakeSpotify } = require('./fakeSpotify');

const ADMIN_URL = process.env.TEST_DATABASE_URL || '';
const skip = ADMIN_URL ? false : 'Set TEST_DATABASE_URL to run PostgreSQL integration tests';
const ADMIN = { email: 'admin@example.org', password: 'Integration-pass-123' };

function createClient(base) {
  const jar = new Map();
  const ip = `10.0.${crypto.randomInt(255)}.${crypto.randomInt(1, 255)}`;
  const call = async (path, { method, body, headers = {} } = {}) => {
    const cookie = [...jar].map(([k, v]) => `${k}=${v}`).join('; ');
    const res = await fetch(base + path, {
      method: method || (body !== undefined ? 'POST' : 'GET'),
      redirect: 'manual',
      headers: { 'content-type': 'application/json', 'x-forwarded-for': ip, cookie, ...headers },
      body: body !== undefined ? JSON.stringify(body) : undefined
    });
    for (const raw of res.headers.getSetCookie()) {
      const [pair] = raw.split(';');
      const i = pair.indexOf('=');
      const value = pair.slice(i + 1);
      if (value) jar.set(pair.slice(0, i), value);
      else jar.delete(pair.slice(0, i));
    }
    const text = await res.text();
    let json = null;
    try { json = JSON.parse(text); } catch { /* not JSON */ }
    return { status: res.status, body: json, text, headers: res.headers, location: res.headers.get('location') };
  };
  call.jar = jar;
  return call;
}

async function startPgApp() {
  const name = `sq_test_${crypto.randomBytes(6).toString('hex')}`;
  const admin = new Client({ connectionString: ADMIN_URL });
  await admin.connect();
  await admin.query(`CREATE DATABASE ${name}`);
  const url = new URL(ADMIN_URL);
  url.pathname = `/${name}`;
  Object.assign(process.env, {
    DATABASE_URL: url.toString(),
    SESSION_SECRET: 'integration-session-secret-integration-session',
    ENCRYPTION_KEY: 'integration-encryption-key-integration-key',
    PUBLIC_ORIGIN: 'http://localhost:3000',
    PLATFORM_ADMIN_EMAIL: ADMIN.email,
    PLATFORM_ADMIN_PASSWORD: ADMIN.password,
    SPOTIFY_API_MAX_CALLS_PER_30S: '100000',
    LOG_LEVEL: 'error',
    NODE_ENV: 'test'
  });
  require('../../utils/expressAsyncPatch');
  const spotify = installFakeSpotify();
  const { createOssApp, attachOssErrorHandler } = require('../../createOssApp');
  const db = require('../../db/pool');
  const { encrypt } = require('../../utils/encryption');
  const app = await createOssApp();
  attachOssErrorHandler(app);
  const server = await new Promise((resolve) => {
    const s = app.listen(0, '127.0.0.1', () => resolve(s));
  });
  const base = `http://127.0.0.1:${server.address().port}`;

  await db.query('UPDATE users SET spotify_client_id = $1, spotify_client_secret_enc = $2', ['fake-client', encrypt('fake-secret')]);
  const owner = createClient(base);
  const login = await owner('/api/platform/login/email', { body: ADMIN });
  if (login.status !== 200) throw new Error(`Login failed: ${login.text}`);

  let n = 0;
  async function createQueue(config = {}) {
    n += 1;
    const slug = `queue-${n}`;
    const created = await owner('/api/platform/instances', { body: { slug, displayName: slug } });
    if (created.status !== 201) throw new Error(`Create queue failed: ${created.text}`);
    const instance = await db.queryOne(
      `UPDATE instances SET spotify_refresh_token_enc = $2, spotify_user_id = 'fake-user' WHERE slug = $1 RETURNING *`,
      [slug, encrypt('fake-refresh')]
    );
    const { setConfig } = require('../../utils/config');
    for (const [k, v] of Object.entries({ fingerprinting_enabled: 'false', ...config })) await setConfig(instance.id, k, String(v));
    const api = `/${slug}/api`;
    const scoped = (client) => {
      const fn = (path, opts) => client(api + path, opts);
      fn.jar = client.jar;
      fn.raw = client;
      return fn;
    };
    return {
      slug,
      id: instance.id,
      instance,
      admin: scoped(owner),
      async guest(body = {}) {
        const g = scoped(createClient(base));
        const r = await g('/fingerprint/generate', { body });
        if (r.status !== 200) throw new Error(`Fingerprint failed: ${r.text}`);
        return g;
      },
      anon: () => scoped(createClient(base)),
      config: (k, v) => setConfig(instance.id, k, String(v))
    };
  }

  async function stop() {
    spotify.restore();
    server.closeAllConnections?.();
    await new Promise((resolve) => server.close(resolve));
    await db.getPool().end();
    await admin.query(`DROP DATABASE IF EXISTS ${name} WITH (FORCE)`);
    await admin.end();
  }

  return { base, db, owner, spotify, createQueue, client: () => createClient(base), stop };
}

module.exports = { startPgApp, skip, ADMIN };
