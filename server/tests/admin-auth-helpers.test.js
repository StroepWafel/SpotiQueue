const test = require('node:test');
const assert = require('node:assert/strict');
const { hasLegacyAdminSession } = require('../middleware/adminSession');

test('hasLegacyAdminSession respects instance binding', () => {
  const req = { session: { adminAuthenticated: true, adminInstanceId: 'a' } };
  assert.equal(hasLegacyAdminSession(req, 'a'), true);
  assert.equal(hasLegacyAdminSession(req, 'b'), false);
});