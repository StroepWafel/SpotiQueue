/** Owner-fixed sponsor link; self-hosters cannot override. */
export const SPONSOR_URL = 'https://github.com/sponsors/stroepwafel';

export const DONATION_CONFIG_KEYS = new Set([
  'donation_url',
  'donation_banner_enabled',
  'donation_footer_enabled'
]);

export function getPublicDonationFields() {
  return {
    donation_url: SPONSOR_URL,
    donation_banner_enabled: false,
    donation_footer_enabled: true
  };
}