const express = require('express');
const axios = require('axios');
const crypto = require('crypto');
const { query, queryOne } = require('../db/pool');
const { isGithubOAuthConfigured } = require('../utils/guest-auth');
const { getPublicOrigin, safeInstanceReturnTo } = require('../utils/domains');

const router = express.Router({ mergeParams: true });

function guestRedirectUri(slug) {
  return `${getPublicOrigin()}/${slug}/api/github/callback`;
}

router.get('/login', async (req, res) => {
  try {
    if (!(await isGithubOAuthConfigured())) {
      return res.status(400).json({ error: 'GitHub OAuth not configured' });
    }
    const { getGithubOAuthConfig } = require('../utils/platformSettings');
    const gh = await getGithubOAuthConfig();
    const clientId = gh.clientId;
    if (!clientId) {
      return res.status(400).json({ error: 'GitHub OAuth not configured' });
    }

    const state = crypto.randomBytes(16).toString('hex');
    const slug = req.instanceSlug;
    res.cookie('github_oauth_state', state, {
      httpOnly: true,
      maxAge: 10 * 60 * 1000,
      sameSite: 'lax'
    });
    res.cookie('github_oauth_slug', slug, {
      httpOnly: true,
      maxAge: 10 * 60 * 1000,
      sameSite: 'lax'
    });

    const redirectUri = gh.redirectUri || guestRedirectUri(slug);
    const authUrl =
      `https://github.com/login/oauth/authorize?` +
      `client_id=${encodeURIComponent(clientId)}&` +
      `redirect_uri=${encodeURIComponent(redirectUri)}&` +
      `scope=read:user&` +
      `state=${state}`;

    res.json({ authUrl });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

router.get('/callback', async (req, res) => {
  const { code, state } = req.query;
  const storedState = req.cookies.github_oauth_state;
  const slug = req.cookies.github_oauth_slug || req.instanceSlug;
  res.clearCookie('github_oauth_state');
  res.clearCookie('github_oauth_slug');

  const returnBase = `${getPublicOrigin()}/${slug}`;

  if (!state || state !== storedState) {
    return res.status(403).send('State mismatch. Please try again.');
  }
  if (!code) return res.redirect(`${returnBase}/?error=github_auth_failed`);

  try {
    const instanceId = req.instanceId;
    const { getGithubOAuthConfig } = require('../utils/platformSettings');
    const gh = await getGithubOAuthConfig();
    const redirectUri = gh.redirectUri || guestRedirectUri(slug);

    const tokenRes = await axios.post(
      'https://github.com/login/oauth/access_token',
      {
        client_id: gh.clientId,
        client_secret: gh.clientSecret,
        code,
        redirect_uri: redirectUri
      },
      { headers: { Accept: 'application/json' } }
    );

    const accessToken = tokenRes.data.access_token;
    if (!accessToken) return res.redirect(`${returnBase}/?error=github_token_failed`);

    const userRes = await axios.get('https://api.github.com/user', {
      headers: { Authorization: `Bearer ${accessToken}`, 'User-Agent': 'SpotiQueue' }
    });

    const u = userRes.data;
    let fingerprintId = req.cookies.fingerprint_id || crypto.randomBytes(16).toString('hex');
    const now = Math.floor(Date.now() / 1000);
    const existing = await queryOne(
      'SELECT * FROM fingerprints WHERE instance_id = $1 AND id = $2',
      [instanceId, fingerprintId]
    );

    if (!existing) {
      await query(
        `INSERT INTO fingerprints (instance_id, id, first_seen, status, username, github_id, github_username, github_avatar)
         VALUES ($1, $2, $3, 'active', $4, $5, $6, $7)`,
        [instanceId, fingerprintId, now, u.login, String(u.id), u.login, u.avatar_url]
      );
    } else {
      await query(
        `UPDATE fingerprints SET username = $3, github_id = $4, github_username = $5, github_avatar = $6
         WHERE instance_id = $1 AND id = $2`,
        [instanceId, fingerprintId, u.login, String(u.id), u.login, u.avatar_url]
      );
    }

    res.cookie('fingerprint_id', fingerprintId, {
      httpOnly: true,
      maxAge: 365 * 24 * 60 * 60 * 1000,
      sameSite: 'lax'
    });

    const next = safeInstanceReturnTo(req.query.next, slug);
    res.redirect(`${getPublicOrigin()}${next}?github_auth=success`);
  } catch (error) {
    console.error('GitHub OAuth error:', error.response?.data || error.message);
    res.redirect(`${returnBase}/?error=github_auth_failed`);
  }
});

router.get('/status', async (req, res) => {
  const configured = await isGithubOAuthConfigured();
  res.json({ configured, github_oauth_configured: configured });
});

module.exports = router;