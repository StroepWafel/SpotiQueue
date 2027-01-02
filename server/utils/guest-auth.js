const { getConfig } = require('./config');
const { getGoogleOAuthConfig, getGithubOAuthConfig, getDiscordOAuthConfig } = require('./platformSettings');

async function isConfigEnabled(instanceId, key) {
  return (await getConfig(instanceId, key)) === 'true';
}

async function isGithubOAuthConfigured() {
  const gh = await getGithubOAuthConfig();
  return !!(gh.clientId && gh.clientSecret);
}

async function isGoogleOAuthConfigured() {
  const g = await getGoogleOAuthConfig();
  return !!(g.clientId && g.clientSecret);
}

async function isDiscordOAuthConfigured() {
  const d = await getDiscordOAuthConfig();
  return !!(d.clientId && d.clientSecret);
}

async function getGuestAuthRequirements(instanceId, fingerprint) {
  const requireGithubAuth = await isConfigEnabled(instanceId, 'require_github_auth');
  const requireGoogleAuth = await isConfigEnabled(instanceId, 'require_google_auth');
  const hasGithubAuth = !!fingerprint?.github_id;
  const hasGoogleAuth = !!fingerprint?.google_id;
  const needsGithubAuth = requireGithubAuth && !hasGithubAuth;
  const needsGoogleAuth = requireGoogleAuth && !hasGoogleAuth;
  return {
    requireGithubAuth,
    requireGoogleAuth,
    hasGithubAuth,
    hasGoogleAuth,
    needsGithubAuth,
    needsGoogleAuth,
    authRequired: needsGithubAuth || needsGoogleAuth,
    instanceRequiresAuth: requireGithubAuth || requireGoogleAuth,
    githubOAuthConfigured: await isGithubOAuthConfigured(),
    googleOAuthConfigured: await isGoogleOAuthConfigured()
  };
}

function sendAuthRequiredResponse(res, requirements) {
  const missing = [];
  if (requirements.needsGithubAuth) missing.push('GitHub');
  if (requirements.needsGoogleAuth) missing.push('Google');
  const suffix = missing.length ? `: ${missing.join(' and ')}` : '';
  return res.status(403).json({
    error: `Authentication required${suffix}`,
    auth_required: true,
    requirements
  });
}

module.exports = {
  getGuestAuthRequirements,
  sendAuthRequiredResponse,
  isGithubOAuthConfigured,
  isGoogleOAuthConfigured,
  isDiscordOAuthConfigured
};