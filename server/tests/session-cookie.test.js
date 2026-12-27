const test = require('node:test');
const assert = require('node:assert');
const express = require('express');
const session = require('express-session');

const ENV_KEYS = ['NODE_ENV', 'PUBLIC_ORIGIN', 'SESSION_SECRET', 'ALLOW_INSECURE_DEV', 'BASE_DOMAIN'];

async function withSessionApp(env, fn) {
  const saved = Object.fromEntries(ENV_KEYS.map((k) => [k, process.env[k]]));
  for (const k of ENV_KEYS) delete process.env[k];
  Object.assign(process.env, { SESSION_SECRET: 'test-secret-test-secret-test-secret', ...env });
  const { createSessionMiddleware } = require('../sessionMiddleware');
  const { clearSessionCookie } = require('../utils/sessionCookies');
  const app = express();
  app.set('trust proxy', 1);
  app.use(createSessionMiddleware('spotiqueue.sid', { store: new session.MemoryStore() }));
  app.post('/login', (req, res) => {
    req.session.userId = 'user-1';
    res.json({ success: true });
  });
  app.get('/session', (req, res) => res.json({ authenticated: !!req.session.userId }));
  app.post('/logout', (req, res) => {
    req.session.destroy(() => {
      clearSessionCookie(res);
      res.json({ success: true });
    });
  });
  const server = await new Promise((resolve) => {
    const s = app.listen(0, '127.0.0.1', () => resolve(s));
  });
  const base = `http://127.0.0.1:${server.address().port}`;
  try {
    await fn(base);
  } finally {
    await new Promise((resolve) => server.close(resolve));
    for (const k of ENV_KEYS) {
      if (saved[k] === undefined) delete process.env[k];
      else process.env[k] = saved[k];
    }
  }
}

for (const env of [
  { PUBLIC_ORIGIN: 'http://localhost:3000' },
  { NODE_ENV: 'production', ALLOW_INSECURE_DEV: '1', PUBLIC_ORIGIN: 'http://localhost:3000' },
  { NODE_ENV: 'production' }
]) {
  test(`session cookie is issued over HTTP with ${JSON.stringify(env)}`, async () => {
    await withSessionApp(env, async (base) => {
      const login = await fetch(`${base}/login`, { method: 'POST' });
      const cookie = login.headers.get('set-cookie');
      assert.ok(cookie, 'login must set a session cookie');
      assert.match(cookie, /^spotiqueue\.sid=/);
      assert.doesNotMatch(cookie, /;\s*Secure/i);
      const pair = cookie.split(';')[0];
      const check = await fetch(`${base}/session`, { headers: { cookie: pair } });
      assert.deepStrictEqual(await check.json(), { authenticated: true });
      const logout = await fetch(`${base}/logout`, { method: 'POST', headers: { cookie: pair } });
      assert.match(logout.headers.get('set-cookie') || '', /^spotiqueue\.sid=;/);
    });
  });
}

test('session cookie stays Secure behind an HTTPS proxy', async () => {
  await withSessionApp({ NODE_ENV: 'production', PUBLIC_ORIGIN: 'https://queue.example' }, async (base) => {
    const login = await fetch(`${base}/login`, { method: 'POST', headers: { 'x-forwarded-proto': 'https' } });
    assert.match(login.headers.get('set-cookie') || '', /;\s*Secure/i);
  });
});

test('configured https origin marks matching hosts as secure', () => {
  const { markConfiguredHttpsOrigin } = require('../utils/sessionCookies');
  const saved = process.env.PUBLIC_ORIGIN;
  process.env.PUBLIC_ORIGIN = 'https://queue.example';
  try {
    const match = { secure: false, headers: { host: 'queue.example' } };
    markConfiguredHttpsOrigin(match);
    assert.strictEqual(match.headers['x-forwarded-proto'], 'https');
    const lan = { secure: false, headers: { host: '192.168.1.5:3000' } };
    markConfiguredHttpsOrigin(lan);
    assert.strictEqual(lan.headers['x-forwarded-proto'], undefined);
  } finally {
    if (saved === undefined) delete process.env.PUBLIC_ORIGIN;
    else process.env.PUBLIC_ORIGIN = saved;
  }
});
