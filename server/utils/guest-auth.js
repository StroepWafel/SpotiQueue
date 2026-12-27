const { getConfig } = require('./config');
const { getGithubOAuthConfig, getGoogleOAuthConfig, getDiscordOAuthConfig } = require('./platformSettings');
const {
  parseGuestAuthMode,
  computeGuestAuthRequirements
} = require('../../shared/guestAuthModes.cjs');

async function isGithubOAuthConfigured() {
  const cfg = await getGithubOAuthConfig();
  return !!(cfg.clientId && cfg.clientSecret);
}

async function isGoogleOAuthConfigured() {
  const cfg = await getGoogleOAuthConfig();
  return !!(cfg.clientId && cfg.clientSecret);
}

async function isDiscordOAuthConfigured() {
  const cfg = await getDiscordOAuthConfig();
  return !!(cfg.clientId && cfg.clientSecret);
}

async function getGuestAuthRequirements(instanceId, _fingerprint, guestIdentity) {
  const googleMode = parseGuestAuthMode(await getConfig(instanceId, 'require_google_auth'));
  const githubMode = parseGuestAuthMode(await getConfig(instanceId, 'require_github_auth'));
  const discordMode = parseGuestAuthMode(await getConfig(instanceId, 'require_discord_auth'));

  const googleOAuthConfigured = await isGoogleOAuthConfigured();
  const githubOAuthConfigured = await isGithubOAuthConfigured();
  const discordOAuthConfigured = await isDiscordOAuthConfigured();

  const hasGoogle = !!guestIdentity?.google_id;
  const hasGithub = !!guestIdentity?.github_id;
  const hasDiscord = !!guestIdentity?.discord_id;

  const computed = computeGuestAuthRequirements({
    googleMode,
    githubMode,
    discordMode,
    googleConfigured: googleOAuthConfigured,
    githubConfigured: githubOAuthConfigured,
    discordConfigured: discordOAuthConfigured,
    hasGoogle,
    hasGithub,
    hasDiscord
  });

  return {
    googleAuthMode: googleMode,
    githubAuthMode: githubMode,
    discordAuthMode: discordMode,
    hasGithubAuth: hasGithub,
    hasGoogleAuth: hasGoogle,
    hasDiscordAuth: hasDiscord,
    githubOAuthConfigured,
    googleOAuthConfigured,
    discordOAuthConfigured,
    ...computed
  };
}

function meetsSupplementaryTier(requirements, guestIdentity) {
  if (!requirements || !guestIdentity) return false;
  if (requirements.supplementaryTierMet) return true;
  const checks = [];
  if (requirements.supplementaryGoogleAuth && requirements.googleOAuthConfigured) {
    checks.push(!!guestIdentity.google_id);
  }
  if (requirements.supplementaryGithubAuth && requirements.githubOAuthConfigured) {
    checks.push(!!guestIdentity.github_id);
  }
  if (requirements.supplementaryDiscordAuth && requirements.discordOAuthConfigured) {
    checks.push(!!guestIdentity.discord_id);
  }
  if (checks.length === 0) return true;
  return checks.some(Boolean);
}

/** Prompt for display name only after required guest OAuth is satisfied (or when OAuth is off). */
function shouldPromptGuestUsername(requireUsername, authRequirements, guestAccessAllowed) {
  if (!requireUsername) return false;
  if (authRequirements?.instanceRequiresAuth && !guestAccessAllowed) return false;
  return true;
}

function guestUsernamePromptRequired(
  requireUsername,
  authRequirements,
  guestAccessAllowed,
  fingerprint
) {
  return (
    shouldPromptGuestUsername(requireUsername, authRequirements, guestAccessAllowed) &&
    !fingerprint?.username
  );
}

function guestAuthPublicFields(requirements) {
  return {
    requires_google_auth: requirements.needsGoogleAuth,
    requires_github_auth: requirements.needsGithubAuth,
    requires_discord_auth: requirements.needsDiscordAuth,
    requires_supplementary_choice: requirements.requiresSupplementaryChoice,
    optional_google_auth: requirements.optionalGoogleAuth,
    optional_github_auth: requirements.optionalGithubAuth,
    optional_discord_auth: requirements.optionalDiscordAuth,
    google_oauth_configured: requirements.googleOAuthConfigured,
    github_oauth_configured: requirements.githubOAuthConfigured,
    discord_oauth_configured: requirements.discordOAuthConfigured
  };
}

function sendAuthRequiredResponse(res, requirements) {
  const fields = guestAuthPublicFields(requirements);
  const missing = [];
  if (requirements.needsGoogleAuth) missing.push('Google');
  if (requirements.needsGithubAuth) missing.push('GitHub');
  if (requirements.needsDiscordAuth) missing.push('Discord');
  if (missing.length > 0) {
    return res.status(401).json({
      error: `${missing.join(' and ')} authentication required.`,
      ...fields
    });
  }
  if (requirements.requiresSupplementaryChoice) {
    return res.status(401).json({
      error: 'Sign in with at least one optional provider to continue.',
      ...fields
    });
  }
  if (requirements.instanceRequiresAuth) {
    return res.status(401).json({
      error: 'Guest authentication required.',
      ...fields
    });
  }
  return null;
}

module.exports = {
  isGithubOAuthConfigured,
  isGoogleOAuthConfigured,
  isDiscordOAuthConfigured,
  getGuestAuthRequirements,
  meetsSupplementaryTier,
  shouldPromptGuestUsername,
  guestUsernamePromptRequired,
  guestAuthPublicFields,
  sendAuthRequiredResponse
};
