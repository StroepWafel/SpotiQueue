const axios = require('axios');
const { getGoogleOAuthConfig, getGithubOAuthConfig, getDiscordOAuthConfig } = require('./platformSettings');
const { createOAuthState } = require('./oauthState');

const LABELS = { google: 'Google', github: 'GitHub', discord: 'Discord' };
const CONFIG = { google: getGoogleOAuthConfig, github: getGithubOAuthConfig, discord: getDiscordOAuthConfig };

async function getProviderConfig(provider) {
  return CONFIG[provider]();
}

/** Start a Google, GitHub or Discord flow and return the provider authorize URL. */
async function startOAuth(res, opts) {
  const { provider } = opts;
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
  if (provider === 'discord') {
    const params = new URLSearchParams({
      client_id: config.clientId,
      redirect_uri: redirectUri,
      response_type: 'code',
      scope: 'identify',
      state
    });
    return `https://discord.com/api/oauth2/authorize?${params}`;
  }
  const params = new URLSearchParams({
    client_id: config.clientId,
    redirect_uri: redirectUri,
    scope: 'read:user user:email',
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

  if (provider === 'discord') {
    const tokenRes = await axios.post(
      'https://discord.com/api/oauth2/token',
      new URLSearchParams({
        client_id: config.clientId,
        client_secret: config.clientSecret,
        code,
        redirect_uri: redirectUri,
        grant_type: 'authorization_code'
      }),
      { headers: { 'Content-Type': 'application/x-www-form-urlencoded' }, timeout: 10000 }
    );
    const accessToken = tokenRes.data?.access_token;
    if (!accessToken) return null;
    const userRes = await axios.get('https://discord.com/api/users/@me', {
      headers: { Authorization: `Bearer ${accessToken}` },
      timeout: 10000
    });
    return userRes.data?.id ? { profile: userRes.data, refreshToken: tokenRes.data.refresh_token || null } : null;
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
