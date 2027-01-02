const { it } = require('node:test');
const assert = require('node:assert/strict');
const { hashPassword, verifyPassword, DUMMY_HASH } = require('../utils/password');

it('verifies hashes made by bcrypt 5', async () => {
  const legacy = '$2b$04$gEn9uTor3ordfLKZIovpp.iJ.0SIWoBm1JcyecQjM738tDqXAtFO6';
  assert.equal(await verifyPassword('Legacy-pass-123', legacy), true);
  assert.equal(await verifyPassword('wrong-password', legacy), false);
});

it('hashes and verifies new passwords', async () => {
  const hash = await hashPassword('Fresh-pass-123');
  assert.match(hash, /^\$2b\$12\$/);
  assert.equal(await verifyPassword('Fresh-pass-123', hash), true);
  assert.equal(await verifyPassword('Fresh-pass-123', DUMMY_HASH), false);
});
