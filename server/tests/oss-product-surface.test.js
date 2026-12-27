const { describe, it } = require('node:test');
const assert = require('node:assert/strict');
const { isSaasOnlyPagePath } = require('../ossProductSurface');

describe('ossProductSurface', () => {
  it('flags SaaS-only marketing and legal paths', () => {
    assert.equal(isSaasOnlyPagePath('/gallery'), false);
    assert.equal(isSaasOnlyPagePath('/guest-auth'), false);
    assert.equal(isSaasOnlyPagePath('/docs/public-api/v1'), true);
    assert.equal(isSaasOnlyPagePath('/party'), false);
    assert.equal(isSaasOnlyPagePath('/party/admin'), false);
    assert.equal(isSaasOnlyPagePath('/party/guest-auth'), true);
  });

  it('ships no guest legal footer', () => {
    const fs = require('fs');
    const path = require('path');
    const footer = fs.readFileSync(path.join(__dirname, '../../client/src/components/GuestFooter.jsx'), 'utf8');
    assert.doesNotMatch(footer, /LEGAL_FOOTER|CONTACT_EMAIL|\/terms|\/privacy/);
  });
});