const { describe, it } = require('node:test');
const assert = require('node:assert/strict');
const { fakeUpdateTarget, FAKE_UPDATE_REF, resolveToggle } = require('../utils/ossUpdate');

describe('fake update target', () => {
  it('is available and labelled as a test', () => {
    const target = fakeUpdateTarget();
    assert.equal(target.ref, FAKE_UPDATE_REF);
    assert.equal(target.kind, 'test');
    assert.equal(target.available, true);
  });

  it('stays off unless the stored choice or environment turns it on', () => {
    assert.equal(resolveToggle(null, undefined, false), false);
    assert.equal(resolveToggle('false', 'true', false), false);
    assert.equal(resolveToggle('true', 'false', false), true);
    assert.equal(resolveToggle(null, 'true', false), true);
  });
});
