const express = require('express');
const axios = require('axios');
const rateLimit = require('express-rate-limit');
const { query, queryOne } = require('../db/pool');
const { getPublicOrigin, safeInstanceReturnTo } = require('../utils/domains');
const { isGithubOAuthConfigured, isGoogleOAuthConfigured, isDiscordOAuthConfigured } = require('../utils/guest-auth');
const { startOAuth, fetchOAuthProfile, LABELS } = require('../utils/oauthProviders');
const { routeHandler, readString } = require('../utils/routeHandler');
const { resolveGuestFingerprint, newGuestFingerprintId, setGuestFingerprintCookie } = require('../utils/guestFingerprint');
const {
  createGuestIdentity,
  setGuestIdentityCookie,
  createGuestSession,
  getGuestIdentityFromCookie,
  revokeGuestSessionsForIdentity,
  clearGuestSessionCookie,
  clearGuestIdentityCookie
} = require('../utils/guest-sessions');
const { discordAvatarUrl, normalizeDiscordAvatarUrl } = require('../utils/discordProfile');
const { maybeRefreshDiscordGuestIdentity } = require('../utils/discordProfileRefresh');
const { normalizeEmail } = require('../utils/email');
const { linkGuestEmailAllowlist } = require('../utils/guestWhitelist');
const logger = require('../utils/logger');

const guestOAuthLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  max: 300,
  standardHeaders: true,
  legacyHeaders: false,
  message: { error: 'Too many attempts. Wait a few minutes and try again.' }
});

const IS_CONFIGURED = {
  google: isGoogleOAuthConfigured,
  github: isGithubOAuthConfigured,
  discord: isDiscordOAuthConfigured
};

/** Per-queue start, status and unlink routes. The callback is shared at /api/oauth/{provider}/callback. */
function createGuestOAuthRouter(provider) {
  const router = express.Router({ mergeParams: true });
  const label = LABELS[provider];

  router.get('/login', guestOAuthLimiter, routeHandler(`guest_${provider}_login_failed`, `Could not start ${label} sign-in`, async (req, res) => {
    const authUrl = await startOAuth(res, {
      provider,
      flow: 'guest',
      instanceId: req.instanceId,
      instanceSlug: req.instanceSlug,
      returnTo: readString(req.query.return_to, 512),
      fingerprintId: resolveGuestFingerprint(req)
    });
    res.json({ authUrl });
  }));

  router.get('/status', routeHandler(`guest_${provider}_status_failed`, `Could not load ${label} status`, async (req, res) => {
    let identity = await getGuestIdentityFromCookie(req);
    if (provider === 'discord' && identity?.discord_id) {
      identity = (await maybeRefreshDiscordGuestIdentity(identity)) || identity;
    }
    const configured = await IS_CONFIGURED[provider]();
    let guest = null;
    if (identity) {
      const avatar = identity[`${provider}_avatar`];
      guest = {
        [`${provider}_username`]: identity[`${provider}_username`],
        [`${provider}_avatar`]: provider === 'discord' ? normalizeDiscordAvatarUrl(avatar, identity.discord_id) : avatar
      };
    }
    res.json({
      configured,
      [`${provider}_oauth_configured`]: configured,
      linked: !!identity?.[`${provider}_id`],
      guest
    });
  }));

  router.post('/unlink', routeHandler(`guest_${provider}_unlink_failed`, `Could not unlink ${label}`, async (req, res) => {
    const identity = await getGuestIdentityFromCookie(req);
    let remaining = null;
    if (identity) {
      const extra = provider === 'discord' ? ', discord_refresh_token_enc = NULL, discord_avatar_refreshed_at = NULL' : '';
      remaining = await queryOne(
        `UPDATE guest_identities
         SET ${provider}_id = NULL, ${provider}_username = NULL, ${provider}_avatar = NULL${extra}, updated_at = NOW()
         WHERE id = $1 RETURNING *`,
        [identity.id]
      );
      await revokeGuestSessionsForIdentity(identity.id, resolveGuestFingerprint(req), req.instanceId);
    }
    clearGuestSessionCookie(res);
    if (!remaining?.google_id && !remaining?.github_id && !remaining?.discord_id) {
      clearGuestIdentityCookie(res);
    }
    res.json({ success: true });
  }));

  return router;
}

async function githubVerifiedEmail(headers) {
  try {
    const res = await axios.get('https://api.github.com/user/emails', { headers, timeout: 10000 });
    const emails = Array.isArray(res.data) ? res.data : [];
    const pick = emails.find((e) => e.primary && e.verified && e.email) || emails.find((e) => e.verified && e.email);
    return pick ? normalizeEmail(pick.email) : '';
  } catch (err) {
    logger.warn('github_emails_fetch_failed', logger.errorFields(err));
    return '';
  }
}

async function describeProfile(provider, result) {
  const u = result.profile;
  const id = String(u.id);
  if (provider === 'google') {
    if (u.verified_email !== true) return null;
    const email = normalizeEmail(u.email);
    return { id, username: email || u.name || `google-${id}`, avatar: u.picture || null, email };
  }
  if (provider === 'github') {
    const email = await githubVerifiedEmail(result.headers);
    return { id, username: u.login || `github-${id}`, avatar: u.avatar_url || null, email };
  }
  return {
    id,
    username: u.global_name || u.username || `discord-${id}`,
    avatar: discordAvatarUrl(u),
    email: '',
    refreshToken: result.refreshToken
  };
}

async function completeGuestOAuth(req, res, oauth, instance) {
  const provider = oauth.provider;
  const returnTo = `${getPublicOrigin()}${safeInstanceReturnTo(oauth.return_to, instance.slug)}`;
  const fail = (reason) => res.redirect(`${returnTo}?error=${provider}_${reason}`);
  const code = readString(req.query.code, 2048);
  if (!code) return fail('auth_failed');

  try {
    const result = await fetchOAuthProfile(provider, code, oauth.redirect_uri);
    if (!result) return fail(provider === 'google' ? 'auth_failed' : 'token_failed');
    const profile = await describeProfile(provider, result);
    if (!profile) {
      logger.warn(`guest_${provider}_oauth_unverified_email`, { instanceId: instance.id });
      return fail('auth_failed');
    }

    const existing = await getGuestIdentityFromCookie(req);
    const { identity, rawCookieToken } = await createGuestIdentity(
      {
        [`${provider}Id`]: profile.id,
        [`${provider}Username`]: profile.username,
        [`${provider}Avatar`]: profile.avatar,
        discordRefreshToken: profile.refreshToken || null,
        verifiedEmail: profile.email || null
      },
      { mergeIdentityId: existing?.id }
    );
    setGuestIdentityCookie(res, rawCookieToken);

    // Always mint a new device id. A client-supplied fingerprint row is never rebound.
    const fingerprintId = newGuestFingerprintId();
    await query(
      `INSERT INTO fingerprints (id, instance_id, guest_identity_id, first_seen, status, username,
         ${provider}_id, ${provider}_username, ${provider}_avatar)
       VALUES ($1, $2, $3, $4, 'active', $5, $6, $5, $7)`,
      [fingerprintId, instance.id, identity.id, Math.floor(Date.now() / 1000), profile.username, profile.id, profile.avatar]
    );
    setGuestFingerprintCookie(res, fingerprintId);
    await createGuestSession(res, instance.id, identity.id, fingerprintId);
    if (profile.email) {
      try {
        await linkGuestEmailAllowlist(instance.id, { email: profile.email, guestIdentityId: identity.id, fingerprintId });
      } catch (err) {
        // Another entry already holds one of these identifiers.
        if (err.code !== '23505') throw err;
      }
    }

    logger.info(`guest_${provider}_oauth_success`, { instanceId: instance.id, guestIdentityId: identity.id });
    return res.redirect(`${returnTo}?${provider}_auth=success`);
  } catch (error) {
    logger.error(`guest_${provider}_oauth_failed`, { instanceId: instance.id, ...logger.errorFields(error) });
    if (!res.headersSent) return fail('auth_failed');
  }
}

module.exports = { createGuestOAuthRouter, completeGuestOAuth };
