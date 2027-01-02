const { describe, it } = require('node:test');
const assert = require('node:assert/strict');
const { shouldRecordGuestFingerprintActivity } = require('../utils/fingerprintActivity');

function req(method, path) {
  return { method, path };
}

describe('shouldRecordGuestFingerprintActivity', () => {
  it('records guest POST prequeue submit', () => {
    assert.equal(shouldRecordGuestFingerprintActivity(req('POST', '/prequeue/submit')), true);
  });

  it('skips owner prequeue approve', () => {
    assert.equal(shouldRecordGuestFingerprintActivity(req('POST', '/prequeue/approve/abc')), false);
  });

  it('skips instance admin API', () => {
    assert.equal(shouldRecordGuestFingerprintActivity(req('POST', '/admin/devices/block')), false);
  });

  it('records queue add and fingerprint generate', () => {
    assert.equal(shouldRecordGuestFingerprintActivity(req('POST', '/queue/add')), true);
    assert.equal(shouldRecordGuestFingerprintActivity(req('POST', '/fingerprint/generate')), true);
  });

  it('skips GET polling', () => {
    assert.equal(shouldRecordGuestFingerprintActivity(req('GET', '/queue/current')), false);
  });
});
