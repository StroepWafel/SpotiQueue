const { getConfig } = require('./config');
const { getGoogleOAuthConfig, getGithubOAuthConfig } = require('./platformSettings');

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

async function isLocalGuestAuthEnabled(instanceId) {
  return (await getConfig(instanceId, 'guest_local_auth_enabled')) === 'true';
}

async function getGuestAuthRequirements(fingerprint, instanceId) {
  const requireLocalAuth = await isLocalGuestAuthEnabled(instanceId);
  const requireGithubAuth = await isConfigEnabled(instanceId, 'require_github_auth');
  const requireGoogleAuth = await isConfigEnabled(instanceId, 'require_google_auth');
  const hasGithubAuth = !!fingerprint?.github_id;
  const hasGoogleAuth = !!fingerprint?.google_id;
  const needsGithubAuth = requireGithubAuth && !hasGithubAuth;
  const needsGoogleAuth = requireGoogleAuth && !hasGoogleAuth;
  const hasLocalAuth = !!(fingerprint?.guest_local_username && fingerprint?.password_hash);
  const needsLocalAuth = requireLocalAuth && !hasLocalAuth && !hasGithubAuth && !hasGoogleAuth;
  return {
    requireGithubAuth,
    requireGoogleAuth,
    requireLocalAuth,
    hasGithubAuth,
    hasGoogleAuth,
    hasLocalAuth,
    needsGithubAuth,
    needsGoogleAuth,
    needsLocalAuth,
    authRequired: needsGithubAuth || needsGoogleAuth || needsLocalAuth,
    githubOAuthConfigured: await isGithubOAuthConfigured(),
    googleOAuthConfigured: await isGoogleOAuthConfigured()
  };
}

function sendAuthRequiredResponse(res, requirements) {
  const missing = [];
  if (requirements.needsGithubAuth) missing.push('GitHub');
  if (requirements.needsGoogleAuth) missing.push('Google');
  if (requirements.needsLocalAuth) missing.push('guest account');
  const suffix = missing.length ? `: ${missing.join(' and ')}` : '';
  return res.status(403).json({
    error: `Authentication required${suffix}`,
    auth_required: true,
    requirements
  });
}

module.exports = {
  getGuestAuthRequirements,
  isLocalGuestAuthEnabled,
  sendAuthRequiredResponse,
  isGithubOAuthConfigured,
  isGoogleOAuthConfigured
};