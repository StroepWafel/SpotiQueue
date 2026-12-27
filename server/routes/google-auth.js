const express = require('express');
const axios = require('axios');
const crypto = require('crypto');
const { query, queryOne } = require('../db/pool');
const { isGoogleOAuthConfigured } = require('../utils/guest-auth');
const { getPublicOrigin, safeInstanceReturnTo } = require('../utils/domains');

const router = express.Router({ mergeParams: true });

function guestRedirectUri(slug) {
  return `${getPublicOrigin()}/${slug}/api/google/callback`;
}

router.get('/login', async (req, res) => {
  try {
    if (!(await isGoogleOAuthConfigured())) {
      return res.status(400).json({ error: 'Google OAuth not configured' });
    }
    const { getGoogleOAuthConfig } = require('../utils/platformSettings');
    const g = await getGoogleOAuthConfig();
    if (!g.clientId) {
      return res.status(400).json({ error: 'Google OAuth not configured' });
    }

    const state = crypto.randomBytes(16).toString('hex');
    const slug = req.instanceSlug;
    res.cookie('google_oauth_state', state, {
      httpOnly: true,
      maxAge: 10 * 60 * 1000,
      sameSite: 'lax'
    });
    res.cookie('google_oauth_slug', slug, {
      httpOnly: true,
      maxAge: 10 * 60 * 1000,
      sameSite: 'lax'
    });

    const redirectUri = g.redirectUri || guestRedirectUri(slug);
    const authUrl =
      'https://accounts.google.com/o/oauth2/v2/auth?' +
      `client_id=${encodeURIComponent(g.clientId)}&` +
      `redirect_uri=${encodeURIComponent(redirectUri)}&` +
      `response_type=code&` +
      `scope=${encodeURIComponent('openid email profile')}&` +
      `state=${state}&` +
      `access_type=offline&` +
      `prompt=consent`;

    res.json({ authUrl });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

router.get('/callback', async (req, res) => {
  const { code, state } = req.query;
  const storedState = req.cookies.google_oauth_state;
  const slug = req.cookies.google_oauth_slug || req.instanceSlug;
  res.clearCookie('google_oauth_state');
  res.clearCookie('google_oauth_slug');

  const returnBase = `${getPublicOrigin()}/${slug}`;

  if (!state || state !== storedState) {
    return res.status(403).send('State mismatch. Please try again.');
  }
  if (!code) return res.redirect(`${returnBase}/?error=google_auth_failed`);

  try {
    const instanceId = req.instanceId;
    const { getGoogleOAuthConfig } = require('../utils/platformSettings');
    const g = await getGoogleOAuthConfig();
    const redirectUri = g.redirectUri || guestRedirectUri(slug);

    const tokenRes = await axios.post(
      'https://oauth2.googleapis.com/token',
      new URLSearchParams({
        code,
        client_id: g.clientId,
        client_secret: g.clientSecret,
        redirect_uri: redirectUri,
        grant_type: 'authorization_code'
      }),
      { headers: { 'Content-Type': 'application/x-www-form-urlencoded' } }
    );

    const accessToken = tokenRes.data.access_token;
    if (!accessToken) return res.redirect(`${returnBase}/?error=google_token_failed`);

    const userRes = await axios.get('https://www.googleapis.com/oauth2/v2/userinfo', {
      headers: { Authorization: `Bearer ${accessToken}` }
    });

    const u = userRes.data;
    const googleId = String(u.id);
    const username = u.email || u.name || u.given_name || `google-${googleId}`;
    const avatar = u.picture || null;

    let fingerprintId = req.cookies.fingerprint_id || crypto.randomBytes(16).toString('hex');
    const now = Math.floor(Date.now() / 1000);
    const existing = await queryOne(
      'SELECT * FROM fingerprints WHERE instance_id = $1 AND id = $2',
      [instanceId, fingerprintId]
    );

    if (!existing) {
      await query(
        `INSERT INTO fingerprints (instance_id, id, first_seen, status, username, google_id, google_username, google_avatar)
         VALUES ($1, $2, $3, 'active', $4, $5, $6, $7)`,
        [instanceId, fingerprintId, now, username, googleId, username, avatar]
      );
    } else {
      await query(
        `UPDATE fingerprints SET username = $3, google_id = $4, google_username = $5, google_avatar = $6
         WHERE instance_id = $1 AND id = $2`,
        [instanceId, fingerprintId, username, googleId, username, avatar]
      );
    }

    res.cookie('fingerprint_id', fingerprintId, {
      httpOnly: true,
      maxAge: 365 * 24 * 60 * 60 * 1000,
      sameSite: 'lax'
    });

    if (req.session?.userId) {
      req.session.pendingGuestOAuthLink = {
        instanceId,
        fingerprintId,
        provider: 'google',
        guestUsername: username,
        guestEmail: u.email || null,
        googleId
      };
      await new Promise((resolve, reject) => {
        req.session.save((err) => (err ? reject(err) : resolve()));
      });
      return res.redirect(`${getPublicOrigin()}/${slug}/oauth/link-consent`);
    }

    const next = safeInstanceReturnTo(req.query.next, slug);
    res.redirect(`${getPublicOrigin()}${next}?google_auth=success`);
  } catch (error) {
    console.error('Google OAuth error:', error.response?.data || error.message);
    res.redirect(`${returnBase}/?error=google_auth_failed`);
  }
});

router.get('/status', async (req, res) => {
  const configured = await isGoogleOAuthConfigured();
  res.json({ configured, google_oauth_configured: configured });
});

module.exports = router;