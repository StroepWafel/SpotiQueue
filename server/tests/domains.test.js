const { describe, it } = require('node:test');
const assert = require('node:assert/strict');
const { isValidInstanceSlug, safeInstanceReturnTo, resolveSafeClientNext } = require('../utils/domains');
const { isClientPagePath, isAdminPagePath } = require('../createOssApp');
const { isSaasOnlyPagePath } = require('../ossProductSurface');

describe('domains', () => {
  it('serves the guest and admin pages for every valid slug', () => {
    for (const slug of ['apiary', 'accounting', 'srcfoo', 'terms', 'gallery', 'guest-auth', 'songs', 'display', 'docs']) {
      assert.equal(isValidInstanceSlug(slug), true, slug);
      assert.equal(isSaasOnlyPagePath(`/${slug}`), false, slug);
      assert.equal(isClientPagePath(`/${slug}`), true, slug);
      assert.equal(isAdminPagePath(`/${slug}/admin`), true, slug);
    }
    for (const slug of ['api', 'account', 'dash', 'bigscreen']) assert.equal(isValidInstanceSlug(slug), false, slug);
  });

  it('keeps guest return paths inside the queue', () => {
    assert.equal(safeInstanceReturnTo('/party/songs', 'party'), '/party/songs');
    for (const bad of ['//evil.com', '/other', '/party/\\x', '/party/\0', '/party/../other', 'https://evil.com']) {
      assert.equal(safeInstanceReturnTo(bad, 'party'), '/party', bad);
    }
  });

  it('accepts only relative page paths after sign-in', () => {
    assert.equal(resolveSafeClientNext('/party/admin?p=config&s=guests'), '/party/admin?p=config&s=guests');
    assert.equal(resolveSafeClientNext('/account/settings?p=security'), '/account/settings?p=security');
    for (const bad of ['//evil.com', 'https://evil.com', '/\\evil.com', '/api/platform/logout', '/party/api/x', '/a/../b', '']) {
      assert.equal(resolveSafeClientNext(bad), null, bad);
    }
  });
});
