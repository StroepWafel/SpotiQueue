const { describe, it } = require('node:test');
const assert = require('node:assert/strict');
const { SPONSOR_URL, getPublicDonationFields } = require('../../shared/donation.cjs');

describe('donation config', () => {
  it('exposes fixed sponsor URL with guest donation UI enabled', () => {
    const fields = getPublicDonationFields();
    assert.equal(fields.donation_url, SPONSOR_URL);
    assert.equal(fields.donation_url, 'https://github.com/sponsors/stroepwafel');
    assert.equal(fields.donation_banner_enabled, false);
    assert.equal(fields.donation_footer_enabled, true);
  });
});