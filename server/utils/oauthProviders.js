const axios = require('axios');
const { getGoogleOAuthConfig, getGithubOAuthConfig } = require('./platformSettings');
const { createOAuthState } = require('./oauthState');

const LABELS = { google: 'Google', github: 'GitHub' };

async function getProviderConfig(provider) {
  return provider === 'google' ? getGoogleOAuthConfig() : getGithubOAuthConfig();
}

/** Start a Google or GitHub flow and return the provider authorize URL. */
async function startOAuth(res, opts) {
  const { provider, flow } = opts;
  const config = await getProviderConfig(provider);
  if (!config.clientId || !config.clientSecret) {
    const err = new Error(`${LABELS[provider]} OAuth not configured`);
    err.status = 400;
    throw err;
  }
  const { state, redirectUri } = await createOAuthState(res, opts);
  if (provider === 'google') {
    const params = new URLSearchParams({
      client_id: config.clientId,
      redirect_uri: redirectUri,
      response_type: 'code',
      scope: 'openid email profile',
      state,
      prompt: 'select_account'
    });
    return `https://accounts.google.com/o/oauth2/v2/auth?${params}`;
  }
  const params = new URLSearchParams({
    client_id: config.clientId,
    redirect_uri: redirectUri,
    scope: flow === 'account' ? 'read:user user:email' : 'read:user',
    state
  });
  return `https://github.com/login/oauth/authorize?${params}`;
}

/** Exchange an authorization code for the provider profile, or null when the provider refuses. */
async function fetchOAuthProfile(provider, code, redirectUri) {
  const config = await getProviderConfig(provider);
  if (provider === 'google') {
    const tokenRes = await axios.post(
      'https://oauth2.googleapis.com/token',
      new URLSearchParams({
        code,
        client_id: config.clientId,
        client_secret: config.clientSecret,
        redirect_uri: redirectUri,
        grant_type: 'authorization_code'
      }),
      { headers: { 'Content-Type': 'application/x-www-form-urlencoded' }, timeout: 10000 }
    );
    const accessToken = tokenRes.data?.access_token;
    if (!accessToken) return null;
    const userRes = await axios.get('https://www.googleapis.com/oauth2/v2/userinfo', {
      headers: { Authorization: `Bearer ${accessToken}` },
      timeout: 10000
    });
    return userRes.data?.id ? { profile: userRes.data } : null;
  }

  const tokenRes = await axios.post(
    'https://github.com/login/oauth/access_token',
    { client_id: config.clientId, client_secret: config.clientSecret, code, redirect_uri: redirectUri },
    { headers: { Accept: 'application/json' }, timeout: 10000 }
  );
  const accessToken = tokenRes.data?.access_token;
  if (!accessToken) return null;
  const headers = { Authorization: `Bearer ${accessToken}`, Accept: 'application/vnd.github+json', 'User-Agent': 'SpotiQueue' };
  const userRes = await axios.get('https://api.github.com/user', { headers, timeout: 10000 });
  return userRes.data?.id ? { profile: userRes.data, headers } : null;
}

module.exports = { startOAuth, fetchOAuthProfile, LABELS };
