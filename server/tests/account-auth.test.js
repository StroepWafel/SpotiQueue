const test = require('node:test');
const assert = require('node:assert');
const express = require('express');
const session = require('express-session');

process.env.SESSION_SECRET = 'test-secret-test-secret-test-secret';
process.env.ENCRYPTION_KEY = 'test-encryption-key-test-encryption-key';

const pool = require('../db/pool');
const users = [];

async function fakeQuery(text, params = []) {
  const sql = String(text);
  if (/^\s*(BEGIN|COMMIT|ROLLBACK)|pg_advisory_xact_lock/.test(sql)) return { rows: [], rowCount: 0 };
  if (/INSERT INTO users/.test(sql)) {
    const user = { id: `u${users.length + 1}`, email: params[0], password_hash: params[1], role: 'platform_admin', theme: 'system' };
    users.push(user);
    return { rows: [user], rowCount: 1 };
  }
  if (/FROM users LIMIT 1/.test(sql)) return { rows: users.slice(0, 1) };
  if (/FROM users WHERE email = \$1/.test(sql)) return { rows: users.filter((u) => u.email === params[0]) };
  if (/FROM users WHERE id = \$1/.test(sql)) return { rows: users.filter((u) => u.id === params[0]) };
  if (/UPDATE users SET password_hash/.test(sql)) {
    users.find((u) => u.id === params[0]).password_hash = params[1];
    return { rows: [], rowCount: 1 };
  }
  return { rows: [], rowCount: 0 };
}

pool.query = fakeQuery;
pool.queryOne = async (t, p) => (await fakeQuery(t, p)).rows[0] || null;
pool.queryMany = async (t, p) => (await fakeQuery(t, p)).rows;
pool.getPool = () => ({ connect: async () => ({ query: fakeQuery, release() {} }) });

const { validatePasswordStrength } = require('../utils/password');
const { createFirstAdmin } = require('../utils/userAdmin');
const platformAuth = require('../routes/platform-auth');

test('password rule is only a minimum of 8 characters', () => {
  assert.strictEqual(validatePasswordStrength('aaaaaaaa').ok, true);
  assert.strictEqual(validatePasswordStrength('12345678').ok, true);
  assert.strictEqual(validatePasswordStrength('short').ok, false);
  assert.strictEqual(validatePasswordStrength(12345678).ok, false);
});

test('createFirstAdmin refuses once any user exists', async () => {
  users.push({ id: 'legacy', email: 'legacy@example.org' });
  assert.strictEqual(await createFirstAdmin({ email: 'new@example.org', passwordHash: 'x' }), null);
  users.length = 0;
});

test('single admin account flow', async (t) => {
  const app = express();
  app.use(express.json());
  app.use(session({ secret: 'x', resave: false, saveUninitialized: false }));
  app.use('/api/platform', platformAuth);
  const server = await new Promise((resolve) => {
    const s = app.listen(0, '127.0.0.1', () => resolve(s));
  });
  t.after(() => server.close());
  const base = `http://127.0.0.1:${server.address().port}/api/platform`;
  let cookie = '';
  const call = async (path, body) => {
    const res = await fetch(base + path, {
      method: body ? 'POST' : 'GET',
      headers: { 'content-type': 'application/json', cookie },
      body: body ? JSON.stringify(body) : undefined
    });
    const set = res.headers.get('set-cookie');
    if (set) cookie = set.split(';')[0];
    return { status: res.status, body: await res.json() };
  };

  assert.strictEqual((await call('/session')).body.bootstrapAllowed, true);
  assert.strictEqual((await call('/bootstrap', { email: 'admin@example.org', password: 'short' })).status, 400);
  assert.strictEqual(
    (await call('/bootstrap', { email: 'admin@example.org', password: 'password', confirmPassword: 'different' })).status,
    400
  );
  assert.strictEqual((await call('/bootstrap', { email: 'admin@example.org', password: 'password' })).status, 200);
  assert.strictEqual((await call('/session')).body.authenticated, true);

  assert.strictEqual((await call('/register', { email: 'other@example.org', password: 'password' })).status, 403);
  assert.strictEqual((await call('/bootstrap', { email: 'other@example.org', password: 'password' })).status, 403);
  assert.strictEqual(users.length, 1);

  assert.strictEqual((await call('/password/change', { currentPassword: 'password', newPassword: 'short' })).status, 400);
  assert.strictEqual((await call('/password/change', { currentPassword: 'password', newPassword: 'newpassword' })).status, 200);
  assert.strictEqual((await call('/password/reset', { token: 'abc', password: 'short' })).status, 400);

  await call('/logout', {});
  assert.strictEqual((await call('/session')).body.bootstrapAllowed, false);

  users.push({ ...users[0], id: 'legacy', email: 'legacy@example.org', role: 'user' });
  assert.strictEqual((await call('/login/email', { email: 'legacy@example.org', password: 'newpassword' })).status, 200);
  assert.strictEqual((await call('/session')).body.user.email, 'legacy@example.org');
});
