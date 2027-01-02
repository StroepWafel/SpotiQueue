const { describe, it } = require('node:test');
const assert = require('node:assert/strict');
const {
  resolveSlugFromCandidates,
  rootRedirectPath
} = require('../utils/defaultQueueRedirectLogic');

describe('default queue redirect helpers', () => {
  it('prefers explicit default instance slug over oldest', () => {
    const slug = resolveSlugFromCandidates({
      preferred: { slug: 'party' },
      oldest: { slug: 'main' }
    });
    assert.equal(slug, 'party');
  });

  it('falls back to oldest when preferred missing or invalid', () => {
    assert.equal(
      resolveSlugFromCandidates({ preferred: { slug: '' }, oldest: { slug: 'main' } }),
      'main'
    );
    assert.equal(resolveSlugFromCandidates({ preferred: null, oldest: null }), null);
  });

  it('maps slug to instance path and empty to account', () => {
    assert.equal(rootRedirectPath('party'), '/party');
    assert.equal(rootRedirectPath(null), '/account/');
    assert.equal(rootRedirectPath(''), '/account/');
  });
});