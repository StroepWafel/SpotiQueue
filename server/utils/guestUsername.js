const GUEST_USERNAME_MAX_LENGTH = 50;

/**
 * @param {unknown} raw
 * @returns {{ ok: true, username: string|null } | { ok: false, error: string }}
 */
function normalizeGuestUsername(raw) {
  if (raw == null || raw === '') {
    return { ok: true, username: null };
  }
  if (typeof raw !== 'string') {
    return { ok: false, error: 'Username must be text.' };
  }
  const username = raw.replace(/[\u0000-\u001F\u007F]/g, '').trim();
  if (!username) {
    return { ok: false, error: 'Username cannot be empty.' };
  }
  if (username.length > GUEST_USERNAME_MAX_LENGTH) {
    return {
      ok: false,
      error: `Username must be at most ${GUEST_USERNAME_MAX_LENGTH} characters.`
    };
  }
  return { ok: true, username };
}

module.exports = {
  GUEST_USERNAME_MAX_LENGTH,
  normalizeGuestUsername
};
