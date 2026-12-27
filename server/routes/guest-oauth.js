const express = require('express');
const crypto = require('crypto');
const rateLimit = require('express-rate-limit');
const { query } = require('../db/pool');
const { getPublicOrigin, safeInstanceReturnTo } = require('../utils/domains');
const { isGithubOAuthConfigured, isGoogleOAuthConfigured } = require('../utils/guest-auth');
const { startOAuth, fetchOAuthProfile, LABELS } = require('../utils/oauthProviders');
const { routeHandler, readString } = require('../utils/routeHandler');
const { saveSession } = require('../utils/sessionCookies');
const logger = require('../utils/logger');

const guestOAuthLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  max: 300,
  standardHeaders: true,
  legacyHeaders: false,
  message: { error: 'Too many attempts. Wait a few minutes and try again.' }
});

/** Per-queue start and status routes. The callback is shared at /api/oauth/{provider}/callback. */
function createGuestOAuthRouter(provider) {
  const router = express.Router({ mergeParams: true });
  const label = LABELS[provider];
  const isConfigured = provider === 'google' ? isGoogleOAuthConfigured : isGithubOAuthConfigured;

  router.get('/login', guestOAuthLimiter, routeHandler(`guest_${provider}_login_failed`, `Could not start ${label} sign-in`, async (req, res) => {
    const authUrl = await startOAuth(res, {
      provider,
      flow: 'guest',
      instanceId: req.instanceId,
      instanceSlug: req.instanceSlug,
      returnTo: readString(req.query.return_to, 512),
      fingerprintId: readString(req.cookies?.fingerprint_id, 128)
    });
    res.json({ authUrl });
  }));

  router.get('/status', routeHandler(`guest_${provider}_status_failed`, `Could not load ${label} status`, async (req, res) => {
    const configured = await isConfigured();
    res.json({ configured, [`${provider}_oauth_configured`]: configured });
  }));

  return router;
}

async function completeGuestOAuth(req, res, oauth, instance) {
  const provider = oauth.provider;
  const origin = getPublicOrigin();
  const returnTo = `${origin}${safeInstanceReturnTo(oauth.return_to, instance.slug)}`;
  const fail = (reason) => res.redirect(`${returnTo}?error=${provider}_${reason}`);
  const code = readString(req.query.code, 2048);
  if (!code) return fail('auth_failed');

  try {
    const result = await fetchOAuthProfile(provider, code, oauth.redirect_uri);
    if (!result) return fail('token_failed');
    const u = result.profile;
    const subject = String(u.id);
    const username = provider === 'google'
      ? u.email || u.name || u.given_name || `google-${subject}`
      : u.login || `github-${subject}`;
    const avatar = (provider === 'google' ? u.picture : u.avatar_url) || null;
    const fingerprintId = oauth.fingerprint_id || readString(req.cookies?.fingerprint_id, 128) || crypto.randomBytes(16).toString('hex');

    await query(
      `INSERT INTO fingerprints (instance_id, id, first_seen, status, username, ${provider}_id, ${provider}_username, ${provider}_avatar)
       VALUES ($1, $2, $3, 'active', $4, $5, $4, $6)
       ON CONFLICT (instance_id, id) DO UPDATE
       SET username = EXCLUDED.username,
           ${provider}_id = EXCLUDED.${provider}_id,
           ${provider}_username = EXCLUDED.${provider}_username,
           ${provider}_avatar = EXCLUDED.${provider}_avatar`,
      [instance.id, fingerprintId, Math.floor(Date.now() / 1000), username, subject, avatar]
    );

    res.cookie('fingerprint_id', fingerprintId, {
      httpOnly: true,
      maxAge: 365 * 24 * 60 * 60 * 1000,
      sameSite: 'lax'
    });

    if (provider === 'google' && req.session?.userId) {
      req.session.pendingGuestOAuthLink = {
        instanceId: instance.id,
        fingerprintId,
        provider: 'google',
        guestUsername: username,
        guestEmail: u.email || null,
        googleId: subject
      };
      await saveSession(req);
      return res.redirect(`${origin}/${instance.slug}/oauth/link-consent`);
    }

    return res.redirect(`${returnTo}?${provider}_auth=success`);
  } catch (error) {
    logger.error(`guest_${provider}_oauth_failed`, { ...logger.requestFields(req), ...logger.errorFields(error) });
    if (!res.headersSent) return fail('auth_failed');
  }
}

module.exports = { createGuestOAuthRouter, completeGuestOAuth };
