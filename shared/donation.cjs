/** Owner-fixed sponsor link; self-hosters cannot override. Mirrors shared/donation.js. */
const SPONSOR_URL = 'https://github.com/sponsors/stroepwafel';

function getPublicDonationFields() {
  return {
    donation_url: SPONSOR_URL,
    donation_banner_enabled: false,
    donation_footer_enabled: true
  };
}

module.exports = { SPONSOR_URL, getPublicDonationFields };
