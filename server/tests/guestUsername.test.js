const { describe, it } = require('node:test');
const assert = require('node:assert/strict');
const { normalizeGuestUsername, GUEST_USERNAME_MAX_LENGTH } = require('../utils/guestUsername');

describe('normalizeGuestUsername', () => {
  it('accepts null/empty as no username', () => {
    assert.deepEqual(normalizeGuestUsername(null), { ok: true, username: null });
    assert.deepEqual(normalizeGuestUsername(''), { ok: true, username: null });
  });

  it('trims and accepts normal names', () => {
    assert.deepEqual(normalizeGuestUsername('  DJ Max  '), { ok: true, username: 'DJ Max' });
  });

  it('rejects names over max length', () => {
    const long = 'a'.repeat(GUEST_USERNAME_MAX_LENGTH + 1);
    const result = normalizeGuestUsername(long);
    assert.equal(result.ok, false);
    assert.match(result.error, /50/);
  });

  it('strips control characters', () => {
    assert.deepEqual(normalizeGuestUsername('ab\u0001cd'), { ok: true, username: 'abcd' });
  });
});
