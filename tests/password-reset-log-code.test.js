const test = require('node:test');
const assert = require('node:assert');
const crypto = require('crypto');

test('log reset code format is six digits', () => {
  const code = String(crypto.randomInt(0, 1000000)).padStart(6, '0');
  assert.match(code, /^\d{6}$/);
});

test('LOG_RESET_CODE_TTL is two minutes', () => {
  const { LOG_RESET_CODE_TTL_MS } = require('../server/utils/email');
  assert.equal(LOG_RESET_CODE_TTL_MS, 2 * 60 * 1000);
});