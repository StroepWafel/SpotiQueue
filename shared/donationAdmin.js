/** localStorage value is dismiss expiry timestamp (ms). */
export const ADMIN_DONATION_DISMISS_KEY = 'spotiqueue-donation-admin-dismiss';

const THIRTY_DAYS_MS = 30 * 24 * 60 * 60 * 1000;

export function isAdminDonationDismissed() {
  try {
    const raw = localStorage.getItem(ADMIN_DONATION_DISMISS_KEY);
    if (!raw) return false;
    const expiresAt = Number(raw);
    if (!Number.isFinite(expiresAt)) {
      localStorage.removeItem(ADMIN_DONATION_DISMISS_KEY);
      return false;
    }
    if (Date.now() >= expiresAt) {
      localStorage.removeItem(ADMIN_DONATION_DISMISS_KEY);
      return false;
    }
    return true;
  } catch {
    return false;
  }
}

export function dismissAdminDonationFor30Days() {
  try {
    localStorage.setItem(ADMIN_DONATION_DISMISS_KEY, String(Date.now() + THIRTY_DAYS_MS));
  } catch {
    /* ignore */
  }
}