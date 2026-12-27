const test = require('node:test');
const assert = require('node:assert');
const { isValidInstanceSlug, RESERVED_SLUGS } = require('../server/utils/domains');

test('isValidInstanceSlug accepts user-chosen queue ids', () => {
  assert.equal(isValidInstanceSlug('my-party'), true);
  assert.equal(isValidInstanceSlug('abc'), true);
});

test('isValidInstanceSlug rejects reserved paths', () => {
  assert.equal(isValidInstanceSlug('account'), false);
  assert.equal(RESERVED_SLUGS.has('account'), true);
});