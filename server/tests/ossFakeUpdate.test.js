const { describe, it } = require('node:test');
const assert = require('node:assert/strict');
const { fakeUpdateTarget, FAKE_UPDATE_REF } = require('../utils/ossUpdate');

describe('fake update target', () => {
  it('is available and labelled as a test', () => {
    const target = fakeUpdateTarget();
    assert.equal(target.ref, FAKE_UPDATE_REF);
    assert.equal(target.kind, 'test');
    assert.equal(target.available, true);
  });
});
