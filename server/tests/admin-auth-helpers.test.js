const test = require('node:test');
const assert = require('node:assert/strict');

const pool = require('../db/pool');
pool.queryOne = async (_sql, [instanceId, userId]) =>
  instanceId === 'queue-a' && userId === 'owner' ? { ok: 1 } : null;

const { resolveAdminAuth, requireAdminSession } = require('../middleware/adminSession');

function fakeRes() {
  return {
    statusCode: 200,
    status(code) { this.statusCode = code; return this; },
    json(body) { this.body = body; return this; }
  };
}

test('legacy admin password sessions no longer grant access', async () => {
  const req = { instanceId: 'queue-a', session: { adminAuthenticated: true, adminInstanceId: 'queue-a' } };
  assert.equal((await resolveAdminAuth(req)).authenticated, false);
  const res = fakeRes();
  await requireAdminSession(req, res, () => assert.fail('should not pass'));
  assert.equal(res.statusCode, 401);
});

test('the queue owner account session grants admin access', async () => {
  const req = { instanceId: 'queue-a', session: { userId: 'owner', lastSeenAt: Date.now() } };
  let passed = false;
  await requireAdminSession(req, fakeRes(), () => { passed = true; });
  assert.equal(passed, true);
});

test('another signed-in account is forbidden', async () => {
  const res = fakeRes();
  await requireAdminSession({ instanceId: 'queue-a', session: { userId: 'other' } }, res, () => assert.fail('should not pass'));
  assert.equal(res.statusCode, 403);
});
