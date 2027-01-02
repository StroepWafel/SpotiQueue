const { describe, it } = require('node:test');
const assert = require('node:assert/strict');
const {
  isSaasOnlyPagePath,
  guestLegalFooterEnabled
} = require('../ossProductSurface');

describe('ossProductSurface', () => {
  it('flags SaaS-only marketing and legal paths', () => {
    assert.equal(isSaasOnlyPagePath('/gallery'), false);
    assert.equal(isSaasOnlyPagePath('/guest-auth'), false);
    assert.equal(isSaasOnlyPagePath('/docs/public-api/v1'), true);
    assert.equal(isSaasOnlyPagePath('/party'), false);
    assert.equal(isSaasOnlyPagePath('/party/admin'), false);
    assert.equal(isSaasOnlyPagePath('/party/guest-auth'), true);
  });

  it('guest legal footer is off unless OSS_GUEST_LEGAL_FOOTER is set', () => {
    const prev = process.env.OSS_GUEST_LEGAL_FOOTER;
    delete process.env.OSS_GUEST_LEGAL_FOOTER;
    assert.equal(guestLegalFooterEnabled(), false);
    process.env.OSS_GUEST_LEGAL_FOOTER = '1';
    assert.equal(guestLegalFooterEnabled(), true);
    if (prev === undefined) delete process.env.OSS_GUEST_LEGAL_FOOTER;
    else process.env.OSS_GUEST_LEGAL_FOOTER = prev;
  });
});