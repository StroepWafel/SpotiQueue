/** Guest OAuth config: off | required (must link) | supplementary (one-of tier after all required). */

const GUEST_AUTH_MODES = Object.freeze(['off', 'required', 'supplementary']);

const GUEST_AUTH_CONFIG_KEYS = Object.freeze([
  'require_google_auth',
  'require_github_auth',
  'require_discord_auth'
]);

function parseGuestAuthMode(raw) {
  const v = String(raw ?? '').trim().toLowerCase();
  if (v === 'true' || v === 'required') return 'required';
  if (v === 'supplementary' || v === 'optional') return 'supplementary';
  return 'off';
}

function isGuestAuthMode(value) {
  return GUEST_AUTH_MODES.includes(value);
}

function canonicalGuestAuthMode(raw) {
  return parseGuestAuthMode(raw);
}

function guestAuthModeUsesOAuth(mode) {
  return mode === 'required' || mode === 'supplementary';
}

function validateGuestAuthModeValue(raw) {
  const v = String(raw ?? '').trim().toLowerCase();
  if (v === 'true' || v === 'false') return { ok: true, mode: parseGuestAuthMode(v) };
  if (isGuestAuthMode(v)) return { ok: true, mode: v };
  return { ok: false, error: 'Use off, required, or supplementary.' };
}

/**
 * Pure evaluation of guest OAuth gates from modes + configured flags + linked identity.
 * Required: every required provider must be linked.
 * Supplementary tier: at least one supplementary provider (that is configured) must be linked.
 */
function computeGuestAuthRequirements({
  googleMode,
  githubMode,
  discordMode,
  googleConfigured,
  githubConfigured,
  discordConfigured,
  hasGoogle,
  hasGithub,
  hasDiscord
}) {
  const requireGoogleAuth = googleMode === 'required';
  const requireGithubAuth = githubMode === 'required';
  const requireDiscordAuth = discordMode === 'required';

  const supplementaryGoogleAuth = googleMode === 'supplementary';
  const supplementaryGithubAuth = githubMode === 'supplementary';
  const supplementaryDiscordAuth = discordMode === 'supplementary';

  const needsGoogleAuth = requireGoogleAuth && !hasGoogle;
  const needsGithubAuth = requireGithubAuth && !hasGithub;
  const needsDiscordAuth = requireDiscordAuth && !hasDiscord;

  const supplementaryTier = [];
  if (supplementaryGoogleAuth && googleConfigured) supplementaryTier.push('google');
  if (supplementaryGithubAuth && githubConfigured) supplementaryTier.push('github');
  if (supplementaryDiscordAuth && discordConfigured) supplementaryTier.push('discord');

  const requiredMet = !needsGoogleAuth && !needsGithubAuth && !needsDiscordAuth;
  const supplementaryMet =
    supplementaryTier.length === 0 ||
    (supplementaryTier.includes('google') && hasGoogle) ||
    (supplementaryTier.includes('github') && hasGithub) ||
    (supplementaryTier.includes('discord') && hasDiscord);

  const requiresSupplementaryChoice = requiredMet && supplementaryTier.length > 0 && !supplementaryMet;

  const optionalGoogleAuth =
    supplementaryTier.includes('google') && requiredMet && !supplementaryMet;
  const optionalGithubAuth =
    supplementaryTier.includes('github') && requiredMet && !supplementaryMet;
  const optionalDiscordAuth =
    supplementaryTier.includes('discord') && requiredMet && !supplementaryMet;

  const instanceRequiresAuth =
    requireGoogleAuth ||
    requireGithubAuth ||
    requireDiscordAuth ||
    supplementaryTier.length > 0;

  const authRequired = !requiredMet || !supplementaryMet;

  return {
    requireGoogleAuth,
    requireGithubAuth,
    requireDiscordAuth,
    supplementaryGoogleAuth,
    supplementaryGithubAuth,
    supplementaryDiscordAuth,
    needsGoogleAuth,
    needsGithubAuth,
    needsDiscordAuth,
    optionalGoogleAuth,
    optionalGithubAuth,
    optionalDiscordAuth,
    requiresSupplementaryChoice,
    supplementaryTierMet: supplementaryMet,
    instanceRequiresAuth,
    authRequired
  };
}

module.exports = {
  GUEST_AUTH_MODES,
  GUEST_AUTH_CONFIG_KEYS,
  parseGuestAuthMode,
  isGuestAuthMode,
  canonicalGuestAuthMode,
  guestAuthModeUsesOAuth,
  validateGuestAuthModeValue,
  computeGuestAuthRequirements
};
