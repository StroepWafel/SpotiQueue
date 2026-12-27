const { describe, it, before, after } = require('node:test');
const assert = require('node:assert/strict');

describe('encryption', () => {
  const previous = process.env.ENCRYPTION_KEY;

  before(() => {
    process.env.ENCRYPTION_KEY = 'unit-test-encryption-key';
    delete require.cache[require.resolve('../utils/encryption')];
  });

  after(() => {
    if (previous === undefined) delete process.env.ENCRYPTION_KEY;
    else process.env.ENCRYPTION_KEY = previous;
    delete require.cache[require.resolve('../utils/encryption')];
  });

  it('round-trips plaintext', () => {
    const { encrypt, decrypt } = require('../utils/encryption');
    const cipher = encrypt('hello-smoke');
    assert.equal(typeof cipher, 'string');
    assert.notEqual(cipher, 'hello-smoke');
    assert.equal(decrypt(cipher), 'hello-smoke');
  });

  it('treats empty values as null', () => {
    const { encrypt, decrypt } = require('../utils/encryption');
    assert.equal(encrypt(''), null);
    assert.equal(encrypt(null), null);
    assert.equal(decrypt(''), null);
    assert.equal(decrypt(null), null);
  });

  it('hashShortCode is keyed and scoped', () => {
    const { hashShortCode, hashToken } = require('../utils/encryption');
    assert.equal(hashShortCode('a', '123456'), hashShortCode('a', '123456'));
    assert.notEqual(hashShortCode('a', '123456'), hashShortCode('b', '123456'));
    assert.notEqual(hashShortCode('a', '123456'), hashToken('123456'));
  });

  it('hashToken is stable sha256 hex', () => {
    const { hashToken } = require('../utils/encryption');
    assert.equal(hashToken('abc'), hashToken('abc'));
    assert.equal(hashToken('abc').length, 64);
    assert.notEqual(hashToken('abc'), hashToken('abcd'));
  });
});
