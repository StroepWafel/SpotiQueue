/** Owner-fixed sponsor link; self-hosters cannot override. */
const SPONSOR_URL = 'https://github.com/sponsors/stroepwafel';

const DONATION_CONFIG_KEYS = new Set([
  'donation_url',
  'donation_banner_enabled',
  'donation_footer_enabled'
]);

function getPublicDonationFields() {
  return {
    donation_url: SPONSOR_URL,
    donation_banner_enabled: false,
    donation_footer_enabled: true
  };
}

module.exports = {
  SPONSOR_URL,
  DONATION_CONFIG_KEYS,
  getPublicDonationFields
};