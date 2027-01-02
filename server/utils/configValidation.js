const { getPublicOrigin } = require('./domains');
const { isHardenedRuntime } = require('./runtime');
const { validateVoteBumpConfigKey } = require('./voteBumpLimits');
const { validateCustomThemes, validateActiveTheme } = require('./queueTheme');
const { GUEST_AUTH_CONFIG_KEYS, validateGuestAuthModeValue } = require('../../shared/guestAuthModes.cjs');

/** Practical QR / shareable URL length (byte-mode QR density blows up past this). */
const MAX_QUEUE_URL_LENGTH = 512;

const ALLOWED_INSTANCE_CONFIG_KEYS = new Set([
  'queueing_enabled',
  'prequeue_enabled',
  'search_ui_enabled',
  'url_input_enabled',
  'queue_undo_enabled',
  'queue_undo_max_songs',
  'vote_bump_enabled',
  'vote_bump_first_threshold',
  'vote_bump_growth',
  'vote_bump_max_steps',
  'require_username',
  'require_google_auth',
  'require_github_auth',
  'require_discord_auth',
  'fingerprinting_enabled',
  'cooldown_duration',
  'songs_before_cooldown',
  'rate_limit_redirect_to_admin',
  'rate_limit_custom_message_enabled',
  'rate_limit_custom_message',
  'voting_enabled',
  'voting_downvote_enabled',
  'ban_explicit',
  'aura_enabled',
  'guest_whitelist_enabled',
  'lyrics_delay_seconds',
  'max_song_duration',
  'queue_url',
  'song_whitelist_enabled',
  'song_blacklist_enabled',
  'song_lists_visible',
  'song_whitelist_visible',
  'song_blacklist_visible',
  'song_requests_enabled',
  'theme_enabled',
  'active_theme',
  'custom_themes',
  'guest_show_queue_length_estimate',
  'guest_show_song_time_until',
  'bigscreen_show_queue_length_estimate',
  'bigscreen_show_song_time_until'
]);

function isLocalQueueHost(hostname) {
  return hostname === 'localhost' || hostname === '127.0.0.1';
}

function isSameSiteHost(host, base) {
  if (!host || !base) return false;
  return host === base || host === `www.${base}` || host.endsWith(`.${base}`);
}

/**
 * Accept a relative queue path or a URL on this install. Plain HTTP is allowed
 * only when the install itself is served over HTTP or in insecure dev on localhost.
 */
function validateQueueUrl(raw, origin = getPublicOrigin()) {
  const invalid = (error, code = 'queue_url_invalid') => ({ ok: false, error, code });
  const str = String(raw ?? '').trim();
  if (!str) return { ok: true };
  if (str.length > MAX_QUEUE_URL_LENGTH) {
    return invalid(`Queue URL must be at most ${MAX_QUEUE_URL_LENGTH} characters.`, 'queue_url_too_long');
  }
  const lower = str.toLowerCase();
  if (lower.startsWith('javascript:') || lower.startsWith('data:') || lower.startsWith('vbscript:')) {
    return invalid('Queue URL must be a safe https link or a guest queue path.');
  }
  if (str.startsWith('/')) {
    if (/^\/[a-z0-9-]+(\/.*)?$/i.test(str) && !str.includes('\\')) return { ok: true };
    return invalid('Queue URL path must look like /your-queue-slug.');
  }
  let parsed;
  try {
    parsed = new URL(str);
  } catch {
    return invalid('Queue URL must be a valid https link or a guest queue path.');
  }
  const site = new URL(origin);
  const host = parsed.hostname.toLowerCase();
  const base = site.hostname.toLowerCase();
  const devLocal = !isHardenedRuntime() && isLocalQueueHost(host);
  if (parsed.protocol === 'http:') {
    if (devLocal || (site.protocol === 'http:' && isSameSiteHost(host, base))) return { ok: true };
    return invalid('Queue URL must use https.');
  }
  if (parsed.protocol !== 'https:') return invalid('Queue URL must use https.');
  if (!devLocal && !isSameSiteHost(host, base)) return invalid('Queue URL must point to this SpotiQueue site.');
  return { ok: true };
}

/** @returns {null | { error: string, code: string }} */
function validateConfigValue(key, value) {
  if (!ALLOWED_INSTANCE_CONFIG_KEYS.has(key)) return { error: 'Unknown config key.', code: 'unknown_config_key' };
  let check = null;
  if (key === 'queue_url') check = validateQueueUrl(value);
  else if (key === 'custom_themes') check = validateCustomThemes(value);
  else if (key === 'active_theme') check = validateActiveTheme(value);
  else if (GUEST_AUTH_CONFIG_KEYS.includes(key)) {
    const mode = validateGuestAuthModeValue(value);
    if (!mode.ok) return { error: mode.error, code: 'invalid_guest_auth_mode' };
  } else check = validateVoteBumpConfigKey(key, value);
  if (check && !check.ok) return { error: check.error, code: check.code };
  return null;
}

module.exports = { ALLOWED_INSTANCE_CONFIG_KEYS, MAX_QUEUE_URL_LENGTH, validateQueueUrl, validateConfigValue };
