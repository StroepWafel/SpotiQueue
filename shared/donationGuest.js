/** Set to "1" after the guest dismisses the banner or after the first bigscreen donation view. */
export const GUEST_DONATION_SEEN_KEY = 'spotiqueue-donation-guest-seen';

export function isGuestDonationSeen() {
  try {
    return localStorage.getItem(GUEST_DONATION_SEEN_KEY) === '1';
  } catch {
    return false;
  }
}

export function markGuestDonationSeen() {
  try {
    localStorage.setItem(GUEST_DONATION_SEEN_KEY, '1');
  } catch {
    /* ignore */
  }
}