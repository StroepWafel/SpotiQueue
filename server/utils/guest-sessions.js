const crypto = require('crypto');
const { queryOne, query } = require('../db/pool');
const { hashToken, encrypt } = require('./encryption');

const GUEST_IDENTITY_COOKIE = 'spotiqueue_guest_id';
const GUEST_SESSION_COOKIE = 'spotiqueue_guest_session';

const GUEST_COOKIE_MAX_AGE_MS = 365 * 24 * 60 * 60 * 1000;

/** Secure follows the connection so the cookies still work over plain HTTP on a LAN. */
function guestCookieOpts(res, maxAge) {
  const opts = { httpOnly: true, sameSite: 'lax', secure: !!res.req?.secure, path: '/' };
  if (maxAge) opts.maxAge = maxAge;
  return opts;
}

function readCookie(req, name) {
  const value = req.cookies?.[name];
  return typeof value === 'string' && value && value.length <= 128 ? value : null;
}

function newGuestIdentityCookieToken() {
  return crypto.randomBytes(32).toString('hex');
}

async function rotateGuestIdentityCookieToken(guestIdentityId) {
  const rawToken = newGuestIdentityCookieToken();
  const tokenHash = hashToken(rawToken);
  await query(
    `UPDATE guest_identities SET cookie_token_hash = $2, updated_at = NOW() WHERE id = $1`,
    [guestIdentityId, tokenHash]
  );
  return rawToken;
}

async function getGuestIdentityFromCookie(req) {
  const raw = readCookie(req, GUEST_IDENTITY_COOKIE);
  if (!raw) return null;
  const tokenHash = hashToken(raw);
  return queryOne('SELECT * FROM guest_identities WHERE cookie_token_hash = $1', [tokenHash]);
}

async function getGuestSession(req, instanceId) {
  const token = readCookie(req, GUEST_SESSION_COOKIE);
  if (!token) return null;
  const tokenHash = hashToken(token);
  return queryOne(
    `SELECT * FROM guest_sessions
     WHERE token_hash = $1 AND instance_id = $2 AND expires_at > NOW()`,
    [tokenHash, instanceId]
  );
}

async function createGuestIdentity(
  {
    googleId,
    googleUsername,
    googleAvatar,
    githubId,
    githubUsername,
    githubAvatar,
    discordId,
    discordUsername,
    discordAvatar,
    discordRefreshToken = null,
    discordRefreshTokenEnc = null,
    verifiedEmail
  },
  { mergeIdentityId } = {}
) {
  const discordTokenEnc =
    discordRefreshToken ? encrypt(discordRefreshToken) : discordRefreshTokenEnc || null;
  let identity = null;

  // Prefer merging onto the current cookie identity when the new provider isn't already on another row.
  if (mergeIdentityId) {
    const merge = await queryOne('SELECT * FROM guest_identities WHERE id = $1', [mergeIdentityId]);
    if (merge) {
      let conflict = false;
      if (googleId) {
        const taken = await queryOne(
          'SELECT id FROM guest_identities WHERE google_id = $1 AND id <> $2',
          [googleId, merge.id]
        );
        if (taken) conflict = true;
      }
      if (!conflict && githubId) {
        const taken = await queryOne(
          'SELECT id FROM guest_identities WHERE github_id = $1 AND id <> $2',
          [githubId, merge.id]
        );
        if (taken) conflict = true;
      }
      if (!conflict && discordId) {
        const taken = await queryOne(
          'SELECT id FROM guest_identities WHERE discord_id = $1 AND id <> $2',
          [discordId, merge.id]
        );
        if (taken) conflict = true;
      }
      if (!conflict) identity = merge;
    }
  }

  if (!identity && googleId) {
    identity = await queryOne('SELECT * FROM guest_identities WHERE google_id = $1', [googleId]);
  }
  if (!identity && githubId) {
    identity = await queryOne('SELECT * FROM guest_identities WHERE github_id = $1', [githubId]);
  }
  if (!identity && discordId) {
    identity = await queryOne('SELECT * FROM guest_identities WHERE discord_id = $1', [discordId]);
  }

  const rawCookieToken = newGuestIdentityCookieToken();
  const cookieTokenHash = hashToken(rawCookieToken);

  if (identity) {
    await query(
      `UPDATE guest_identities SET
        google_id = COALESCE($2, google_id),
        google_username = COALESCE($3, google_username),
        google_avatar = COALESCE($4, google_avatar),
        github_id = COALESCE($5, github_id),
        github_username = COALESCE($6, github_username),
        github_avatar = COALESCE($7, github_avatar),
        discord_id = COALESCE($8, discord_id),
        discord_username = COALESCE($9, discord_username),
        discord_avatar = COALESCE($10, discord_avatar),
        verified_email = COALESCE($11, verified_email),
        discord_refresh_token_enc = COALESCE($12, discord_refresh_token_enc),
        discord_avatar_refreshed_at = CASE WHEN $12 IS NOT NULL THEN NOW() ELSE discord_avatar_refreshed_at END,
        cookie_token_hash = $13,
        updated_at = NOW()
       WHERE id = $1`,
      [
        identity.id,
        googleId || null,
        googleUsername,
        googleAvatar,
        githubId || null,
        githubUsername,
        githubAvatar,
        discordId || null,
        discordUsername,
        discordAvatar,
        verifiedEmail || null,
        discordTokenEnc,
        cookieTokenHash
      ]
    );
    identity = await queryOne('SELECT * FROM guest_identities WHERE id = $1', [identity.id]);
    return { identity, rawCookieToken };
  }

  identity = await queryOne(
    `INSERT INTO guest_identities (
       google_id, google_username, google_avatar,
       github_id, github_username, github_avatar,
       discord_id, discord_username, discord_avatar,
       verified_email,
       discord_refresh_token_enc,
       discord_avatar_refreshed_at,
       cookie_token_hash
     ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13)
     RETURNING *`,
    [
      googleId || null,
      googleUsername,
      googleAvatar,
      githubId || null,
      githubUsername,
      githubAvatar,
      discordId || null,
      discordUsername,
      discordAvatar,
      verifiedEmail || null,
      discordTokenEnc,
      discordTokenEnc ? new Date() : null,
      cookieTokenHash
    ]
  );
  return { identity, rawCookieToken };
}

function setGuestIdentityCookie(res, rawCookieToken) {
  res.cookie(GUEST_IDENTITY_COOKIE, rawCookieToken, guestCookieOpts(res, GUEST_COOKIE_MAX_AGE_MS));
}

async function createGuestSession(res, instanceId, guestIdentityId, fingerprintId) {
  const token = crypto.randomBytes(32).toString('hex');
  const tokenHash = hashToken(token);
  const expiresAt = new Date(Date.now() + 365 * 24 * 60 * 60 * 1000);

  await query(
    `INSERT INTO guest_sessions (token_hash, instance_id, guest_identity_id, fingerprint_id, expires_at)
     VALUES ($1, $2, $3, $4, $5)`,
    [tokenHash, instanceId, guestIdentityId || null, fingerprintId || null, expiresAt]
  );

  res.cookie(GUEST_SESSION_COOKIE, token, guestCookieOpts(res, GUEST_COOKIE_MAX_AGE_MS));
  return token;
}

async function revokeGuestSessionsForIdentity(guestIdentityId, fingerprintId = null, instanceId = null) {
  if (guestIdentityId) {
    await query('DELETE FROM guest_sessions WHERE guest_identity_id = $1', [guestIdentityId]);
  }
  if (fingerprintId) {
    // Scope by instance: a fingerprint is device-scoped per queue, and unlinking a
    // provider on one queue must not wipe the guest's sessions on every other queue.
    await query(
      'DELETE FROM guest_sessions WHERE fingerprint_id = $1 AND ($2::uuid IS NULL OR instance_id = $2)',
      [fingerprintId, instanceId]
    );
  }
}

function clearGuestSessionCookie(res) {
  res.clearCookie(GUEST_SESSION_COOKIE, guestCookieOpts(res));
}

function clearGuestIdentityCookie(res) {
  res.clearCookie(GUEST_IDENTITY_COOKIE, guestCookieOpts(res));
}

/**
 * When the instance requires Google/GitHub/Discord, a live hashed guest_session for this
 * instance is required in addition to an identity that meets provider requirements.
 */
async function hasValidGuestAccess(req, instanceId, requirements) {
  const guestIdentity = await getGuestIdentityFromCookie(req);
  const guestSession = await getGuestSession(req, instanceId);

  if (!requirements.instanceRequiresAuth) {
    return { allowed: true, guestIdentity, guestSession };
  }

  if (!guestSession) {
    return { allowed: false, guestIdentity, guestSession };
  }

  if (!guestIdentity) {
    return { allowed: false, guestIdentity, guestSession };
  }

  // Session must belong to this identity when both are present
  if (guestSession.guest_identity_id && guestSession.guest_identity_id !== guestIdentity.id) {
    return { allowed: false, guestIdentity, guestSession };
  }

  const meetsGoogle = !requirements.requireGoogleAuth || guestIdentity.google_id;
  const meetsGithub = !requirements.requireGithubAuth || guestIdentity.github_id;
  const meetsDiscord = !requirements.requireDiscordAuth || guestIdentity.discord_id;
  const { meetsSupplementaryTier } = require('./guest-auth');
  const meetsSupplementary = meetsSupplementaryTier(requirements, guestIdentity);
  if (meetsGoogle && meetsGithub && meetsDiscord && meetsSupplementary) {
    return { allowed: true, guestIdentity, guestSession };
  }

  return { allowed: false, guestIdentity, guestSession };
}

module.exports = {
  GUEST_IDENTITY_COOKIE,
  GUEST_SESSION_COOKIE,
  getGuestIdentityFromCookie,
  getGuestSession,
  createGuestIdentity,
  setGuestIdentityCookie,
  rotateGuestIdentityCookieToken,
  createGuestSession,
  revokeGuestSessionsForIdentity,
  clearGuestSessionCookie,
  clearGuestIdentityCookie,
  hasValidGuestAccess
};
