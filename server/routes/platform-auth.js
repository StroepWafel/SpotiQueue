const express = require('express');
const axios = require('axios');
const crypto = require('crypto');
const rateLimit = require('express-rate-limit');
const { queryOne, query } = require('../db/pool');
const { hashPassword, verifyPassword, validatePasswordStrength, DUMMY_HASH } = require('../utils/password');
const { getAccountOrigin, getApiOrigin, resolveSafeClientNext, isValidInstanceSlug } = require('../utils/domains');
const {
  normalizeEmail,
  isValidEmailFormat,
  createEmailToken,
  consumeEmailToken,
  findEmailToken,
  sendPasswordResetEmail,
  issuePasswordResetLogCode,
  consumePasswordResetLogCode,
  isSmtpConfigured,
  PASSWORD_RESET_TTL_MS,
  PASSWORD_RESET_COOLDOWN_MS
} = require('../utils/email');
const { createPendingTotpToken, resolvePendingTotpChallenge } = require('../utils/pendingTotpToken');
const {
  regenerateSession,
  loadUserSession,
  beginTotpChallenge,
  beginWebAuthnChallenge,
  clearSessionCookie,
  applySessionLifetime,
  destroyUserSessions,
  destroyUserSessionBySid,
  destroyOtherUserSessions,
  listUserSessions,
  saveSession,
  isPendingTotpFresh
} = require('../utils/sessionCookies');
const { mapSessionRow, sortSessions } = require('../utils/sessionDisplay');
const { requirePlatformSession, requireWritablePlatformSession } = require('../middleware/auth');
const {
  userHasWebAuthnCredentials,
  listCredentialsForUser,
  createRegistrationOptions,
  verifyAndStoreRegistration,
  createAuthenticationOptions,
  verifyAuthentication,
  deleteCredential
} = require('../utils/webauthn');
const { generateTotpSecret, verifyTotp, otpauthUrl, generateBackupCodes } = require('../utils/totp');
const { verifyUserTotpOrBackup, enableUserTotp, disableUserTotp, loadUserForTotp } = require('../utils/userTotp');
const { bootstrapAllowed } = require('../utils/userAdmin');
const { linkGoogleToUser, linkGithubToUser } = require('../utils/userOAuthLinks');
const { listOwnedInstances } = require('../utils/createInstance');
const { isHardenedRuntime } = require('../utils/runtime');
const { getGoogleOAuthConfig, getGithubOAuthConfig } = require('../utils/platformSettings');
const logger = require('../utils/logger');

const router = express.Router();
const authLimiter = rateLimit({ windowMs: 15 * 60 * 1000, max: 40 });
const totpLimiter = rateLimit({ windowMs: 15 * 60 * 1000, max: 60 });
const FORGOT_GENERIC = {
  ok: true,
  message: 'If an account exists for that email, check your inbox or server logs for reset instructions.'
};

async function finishLogin(req, res, user, { remember } = {}) {
  const rememberDevice = !!remember;
  if (user.totp_enabled_at) {
    await beginTotpChallenge(req, user.id, { remember: rememberDevice });
    return res.json({
      success: true,
      requiresTotp: true,
      totpChallenge: createPendingTotpToken(user.id, 'platform')
    });
  }
  if (await userHasWebAuthnCredentials(user.id)) {
    await beginWebAuthnChallenge(req, user.id, { remember: rememberDevice });
    return res.json({ success: true, requiresWebAuthn: true });
  }
  await regenerateSession(req);
  loadUserSession(req, user);
  applySessionLifetime(req, { remember: rememberDevice });
  await saveSession(req);
  return res.json({
    success: true,
    user: { id: user.id, email: user.email, role: user.role }
  });
}

async function sendPasswordResetForUser(req, user) {
  if (await isSmtpConfigured()) {
    const tokenResult = await createEmailToken(user.id, 'password_reset', {
      ttlMs: PASSWORD_RESET_TTL_MS,
      cooldownMs: PASSWORD_RESET_COOLDOWN_MS
    });
    if (tokenResult.alreadySent) return FORGOT_GENERIC;
    await sendPasswordResetEmail(user.email, tokenResult.token, user.id);
    return FORGOT_GENERIC;
  }
  await issuePasswordResetLogCode(user.id);
  return { ...FORGOT_GENERIC, delivery: 'log' };
}

router.get('/public-config', async (req, res) => {
  res.json({ oss: true, accountPath: '/account' });
});

router.get('/session', async (req, res) => {
  if (!req.session?.userId) {
    return res.json({
      authenticated: false,
      bootstrapAllowed: await bootstrapAllowed(),
      pendingTotp: isPendingTotpFresh(req),
      pendingWebAuthn: !!req.session?.pendingWebAuthnUserId
    });
  }
  const user = await queryOne(
    `SELECT id, email, role, banned_at, email_verified_at, totp_enabled_at, password_hash, theme, compact_mode FROM users WHERE id = $1`,
    [req.session.userId]
  );
  if (!user) {
    req.session.destroy(() => {});
    return res.json({ authenticated: false });
  }
  const instances = await listOwnedInstances(user.id);
  res.json({
    authenticated: true,
    banned: !!user.banned_at,
    user: {
      id: user.id,
      email: user.email,
      role: user.role,
      totpEnabled: !!user.totp_enabled_at,
      hasPassword: !!user.password_hash,
      theme: user.theme || 'system',
      compactMode: !!user.compact_mode
    },
    instances,
    instanceLimit: { max: null, count: instances.length, canCreate: true }
  });
});

router.post('/register', authLimiter, async (req, res) => {
  const { email, password } = req.body || {};
  if (!email || !password) return res.status(400).json({ error: 'Email and password are required' });
  if (!isValidEmailFormat(email)) return res.status(400).json({ error: 'Invalid email address' });
  const normalized = normalizeEmail(email);
  const existing = await queryOne('SELECT id FROM users WHERE email = $1', [normalized]);
  if (existing) return res.status(409).json({ error: 'An account with this email already exists.' });
  const strength = validatePasswordStrength(password);
  if (!strength.ok) return res.status(400).json({ error: strength.error });
  const passwordHash = await hashPassword(password);
  const user = await queryOne(
    `INSERT INTO users (email, password_hash, email_verified_at) VALUES ($1, $2, NOW()) RETURNING *`,
    [normalized, passwordHash]
  );
  return finishLogin(req, res, user, { remember: !!req.body?.remember });
});

router.post('/bootstrap', authLimiter, async (req, res) => {
  if (!(await bootstrapAllowed())) {
    return res.status(403).json({ error: 'Bootstrap is only allowed when no users exist.' });
  }
  const { email, password } = req.body || {};
  if (!email || !password) return res.status(400).json({ error: 'Email and password are required' });
  const normalized = normalizeEmail(email);
  const strength = validatePasswordStrength(password);
  if (!strength.ok) return res.status(400).json({ error: strength.error });
  const passwordHash = await hashPassword(password);
  const user = await queryOne(
    `INSERT INTO users (email, password_hash, email_verified_at, role) VALUES ($1, $2, NOW(), 'platform_admin') RETURNING *`,
    [normalized, passwordHash]
  );
  return finishLogin(req, res, user, { remember: !!req.body?.remember });
});

router.post('/login/email', authLimiter, async (req, res) => {
  const { email, password, remember } = req.body || {};
  if (!email || !password) return res.status(400).json({ error: 'Email and password are required' });
  const user = await queryOne('SELECT * FROM users WHERE email = $1', [normalizeEmail(email)]);
  if (!user) {
    await verifyPassword(password, DUMMY_HASH);
    return res.status(401).json({ error: 'Invalid email or password' });
  }
  if (!(await verifyPassword(password, user.password_hash || DUMMY_HASH))) {
    return res.status(401).json({ error: 'Invalid email or password' });
  }
  return finishLogin(req, res, user, { remember: !!remember });
});

router.post('/login/totp', totpLimiter, async (req, res) => {
  const challenge = resolvePendingTotpChallenge(req, 'platform');
  if (!challenge.ok) return res.status(challenge.status).json({ error: challenge.error });
  const user = await loadUserForTotp(challenge.userId);
  if (!user) return res.status(403).json({ error: 'Account unavailable' });
  const result = await verifyUserTotpOrBackup(user, req.body?.code);
  if (!result.ok) {
    challenge.recordFailure();
    return res.status(401).json({ error: 'Invalid authentication code' });
  }
  if (await userHasWebAuthnCredentials(user.id)) {
    await beginWebAuthnChallenge(req, user.id);
    return res.json({ success: true, requiresWebAuthn: true });
  }
  await regenerateSession(req);
  loadUserSession(req, user);
  applySessionLifetime(req, { remember: !!req.session.rememberDevice });
  await saveSession(req);
  res.json({ success: true, user: { id: user.id, email: user.email, role: user.role } });
});

router.post('/logout', (req, res) => {
  req.session.destroy(() => {
    clearSessionCookie(res);
    res.json({ success: true });
  });
});

router.post('/password/forgot', authLimiter, async (req, res) => {
  const email = normalizeEmail(req.body?.email);
  if (!isValidEmailFormat(email)) return res.json(FORGOT_GENERIC);
  const user = await queryOne('SELECT id, email, banned_at FROM users WHERE email = $1', [email]);
  if (!user || user.banned_at) return res.json(FORGOT_GENERIC);
  try {
    return res.json(await sendPasswordResetForUser(req, user));
  } catch (err) {
    return res.status(err.status || 500).json({ error: err.message });
  }
});

router.post('/password/reset', authLimiter, async (req, res) => {
  const { token, password, logCode, email } = req.body || {};
  const strength = validatePasswordStrength(password || '');
  if (!strength.ok) return res.status(400).json({ error: strength.error });

  let userId = null;
  if (token) {
    const pending = await findEmailToken(token, 'password_reset');
    if (!pending) return res.status(400).json({ error: 'Invalid or expired reset link' });
    userId = pending.user_id;
    await consumeEmailToken(token, 'password_reset');
  } else if (logCode && email) {
    const user = await queryOne('SELECT id FROM users WHERE email = $1', [normalizeEmail(email)]);
    if (!user) return res.status(400).json({ error: 'Invalid code' });
    const row = await consumePasswordResetLogCode(user.id, logCode);
    if (!row) return res.status(400).json({ error: 'Invalid or expired code' });
    userId = user.id;
  } else {
    return res.status(400).json({ error: 'Reset token or log code required' });
  }

  const user = await loadUserForTotp(userId);
  if (user?.totp_enabled_at && req.body?.totpCode) {
    const totp = await verifyUserTotpOrBackup(user, req.body.totpCode);
    if (!totp.ok) return res.status(401).json({ error: 'Invalid authentication code', requiresTotp: true });
  }

  const passwordHash = await hashPassword(password);
  await query('UPDATE users SET password_hash = $2, updated_at = NOW() WHERE id = $1', [userId, passwordHash]);
  await destroyUserSessions(userId);
  res.json({ success: true });
});

router.post('/password/change', requireWritablePlatformSession, async (req, res) => {
  const user = await loadUserForTotp(req.session.userId);
  if (!user) return res.status(401).json({ error: 'Not authenticated' });
  if (user.password_hash && !(await verifyPassword(req.body?.currentPassword, user.password_hash))) {
    return res.status(401).json({ error: 'Current password is incorrect' });
  }
  const strength = validatePasswordStrength(req.body?.newPassword || '');
  if (!strength.ok) return res.status(400).json({ error: strength.error });
  if (user.totp_enabled_at) {
    const totp = await verifyUserTotpOrBackup(user, req.body?.totpCode);
    if (!totp.ok) return res.status(401).json({ error: 'Invalid authentication code' });
  }
  const passwordHash = await hashPassword(req.body.newPassword);
  await query('UPDATE users SET password_hash = $2, updated_at = NOW() WHERE id = $1', [user.id, passwordHash]);
  await destroyUserSessions(user.id);
  await regenerateSession(req);
  loadUserSession(req, user);
  res.json({ success: true });
});

router.get('/google/login', authLimiter, async (req, res) => {
  const google = await getGoogleOAuthConfig();
  if (!google.clientId) return res.status(400).json({ error: 'Google OAuth not configured' });
  const state = crypto.randomBytes(16).toString('hex');
  req.session.googleOAuthState = state;
  req.session.rememberDevice = req.query.remember === '1';
  const redirectUri = google.redirectUri || `${getApiOrigin()}/api/platform/google/callback`;
  const authUrl =
    `https://accounts.google.com/o/oauth2/v2/auth?client_id=${encodeURIComponent(google.clientId)}` +
    `&redirect_uri=${encodeURIComponent(redirectUri)}&response_type=code&scope=openid%20email%20profile` +
    `&state=${state}&access_type=offline&prompt=consent`;
  res.json({ authUrl });
});

router.get('/google/callback', async (req, res) => {
  const { code, state } = req.query;
  if (!state || state !== req.session.googleOAuthState) return res.status(403).send('State mismatch');
  delete req.session.googleOAuthState;
  if (!code) return res.redirect(`${getAccountOrigin()}/login?error=google_auth_failed`);
  try {
    const google = await getGoogleOAuthConfig();
    const redirectUri = google.redirectUri || `${getApiOrigin()}/api/platform/google/callback`;
    const tokenRes = await axios.post(
      'https://oauth2.googleapis.com/token',
      new URLSearchParams({
        code,
        client_id: google.clientId,
        client_secret: google.clientSecret,
        redirect_uri: redirectUri,
        grant_type: 'authorization_code'
      }),
      { headers: { 'Content-Type': 'application/x-www-form-urlencoded' } }
    );
    const userRes = await axios.get('https://www.googleapis.com/oauth2/v2/userinfo', {
      headers: { Authorization: `Bearer ${tokenRes.data.access_token}` }
    });
    const googleId = String(userRes.data.id);
    const email = normalizeEmail(userRes.data.email);
    let user = await queryOne('SELECT * FROM users WHERE google_id = $1 OR email = $2', [googleId, email]);
    if (!user) {
      user = await queryOne(
        `INSERT INTO users (email, google_id, google_username, google_avatar, google_linked_at, email_verified_at)
         VALUES ($1, $2, $3, $4, NOW(), NOW()) RETURNING *`,
        [email, googleId, userRes.data.email, userRes.data.picture || null]
      );
    } else if (!user.google_id) {
      await query(
        `UPDATE users SET google_id = $2, google_username = $3, google_avatar = $4, google_linked_at = NOW(), email_verified_at = COALESCE(email_verified_at, NOW()) WHERE id = $1`,
        [user.id, googleId, userRes.data.email, userRes.data.picture || null]
      );
    }
    if (user.totp_enabled_at || (await userHasWebAuthnCredentials(user.id))) {
      await finishLogin(req, res, user, { remember: !!req.session.rememberDevice });
      return;
    }
    await regenerateSession(req);
    loadUserSession(req, user);
    applySessionLifetime(req, { remember: !!req.session.rememberDevice });
    await saveSession(req);
    return res.redirect(`${getAccountOrigin()}/dashboard`);
  } catch (err) {
    logger.error('platform_google_oauth_failed', logger.errorFields(err));
    return res.redirect(`${getAccountOrigin()}/login?error=google_auth_failed`);
  }
});

router.get('/github/login', authLimiter, async (req, res) => {
  const github = await getGithubOAuthConfig();
  if (!github.clientId) return res.status(400).json({ error: 'GitHub OAuth not configured' });
  const state = crypto.randomBytes(16).toString('hex');
  req.session.githubOAuthLoginState = state;
  const redirectUri =
    github.platformRedirectUri || `${getApiOrigin()}/api/platform/github/callback`;
  const authUrl =
    `https://github.com/login/oauth/authorize?client_id=${encodeURIComponent(github.clientId)}` +
    `&redirect_uri=${encodeURIComponent(redirectUri)}&scope=read:user%20user:email&state=${state}`;
  res.json({ authUrl });
});

router.get('/github/callback', async (req, res) => {
  const { code, state } = req.query;
  if (!state || state !== req.session.githubOAuthLoginState) return res.status(403).send('State mismatch');
  delete req.session.githubOAuthLoginState;
  if (!code) return res.redirect(`${getAccountOrigin()}/login?error=github_auth_failed`);
  try {
    const github = await getGithubOAuthConfig();
    const redirectUri =
      github.platformRedirectUri || `${getApiOrigin()}/api/platform/github/callback`;
    const tokenRes = await axios.post(
      'https://github.com/login/oauth/access_token',
      { client_id: github.clientId, client_secret: github.clientSecret, code, redirect_uri: redirectUri },
      { headers: { Accept: 'application/json' } }
    );
    const accessToken = tokenRes.data.access_token;
    const userRes = await axios.get('https://api.github.com/user', {
      headers: { Authorization: `Bearer ${accessToken}`, Accept: 'application/vnd.github+json' }
    });
    const githubId = String(userRes.data.id);
    const emailRes = await axios.get('https://api.github.com/user/emails', {
      headers: { Authorization: `Bearer ${accessToken}`, Accept: 'application/vnd.github+json' }
    });
    const primary = (emailRes.data || []).find((e) => e.primary) || emailRes.data?.[0];
    const email = normalizeEmail(primary?.email);
    let user = await queryOne('SELECT * FROM users WHERE github_id = $1 OR email = $2', [githubId, email]);
    if (!user && email) {
      user = await queryOne(
        `INSERT INTO users (email, github_id, github_username, github_avatar, github_linked_at, email_verified_at)
         VALUES ($1, $2, $3, $4, NOW(), NOW()) RETURNING *`,
        [email, githubId, userRes.data.login, userRes.data.avatar_url || null]
      );
    } else if (user && !user.github_id) {
      await linkGithubToUser(user.id, {
        githubId,
        githubUsername: userRes.data.login,
        githubAvatar: userRes.data.avatar_url
      });
    }
    return res.redirect(`${getAccountOrigin()}/dashboard`);
  } catch (err) {
    return res.redirect(`${getAccountOrigin()}/login?error=github_auth_failed`);
  }
});

router.get('/totp/status', requirePlatformSession, async (req, res) => {
  const user = await loadUserForTotp(req.session.userId);
  res.json({ enabled: !!user?.totp_enabled_at });
});

router.post('/totp/setup', requireWritablePlatformSession, async (req, res) => {
  const user = await queryOne('SELECT email FROM users WHERE id = $1', [req.session.userId]);
  const secret = generateTotpSecret();
  req.session.pendingTotpSecret = secret;
  res.json({ secret, otpauthUrl: otpauthUrl(user.email, secret), backupCodes: generateBackupCodes() });
});

router.post('/totp/enable', requireWritablePlatformSession, async (req, res) => {
  const secret = req.session.pendingTotpSecret;
  if (!secret || !verifyTotp(secret, req.body?.code)) {
    return res.status(400).json({ error: 'Invalid code' });
  }
  const backupCodes = Array.isArray(req.body?.backupCodes) ? req.body.backupCodes : generateBackupCodes();
  await enableUserTotp(req.session.userId, secret, backupCodes);
  delete req.session.pendingTotpSecret;
  res.json({ success: true });
});

router.post('/totp/disable', requireWritablePlatformSession, async (req, res) => {
  const user = await loadUserForTotp(req.session.userId);
  const totp = await verifyUserTotpOrBackup(user, req.body?.code);
  if (!totp.ok) return res.status(401).json({ error: 'Invalid authentication code' });
  await disableUserTotp(req.session.userId);
  res.json({ success: true });
});

router.get('/webauthn/credentials', requirePlatformSession, async (req, res) => {
  res.json({ credentials: await listCredentialsForUser(req.session.userId) });
});

router.post('/webauthn/register/options', requireWritablePlatformSession, async (req, res) => {
  const user = await queryOne('SELECT * FROM users WHERE id = $1', [req.session.userId]);
  const options = await createRegistrationOptions(user);
  req.session.pendingWebAuthnRegChallenge = options.challenge;
  res.json(options);
});

router.post('/webauthn/register/verify', requireWritablePlatformSession, async (req, res) => {
  const user = await queryOne('SELECT * FROM users WHERE id = $1', [req.session.userId]);
  const expected = req.session.pendingWebAuthnRegChallenge;
  const cred = await verifyAndStoreRegistration(user, req.body, expected, req.body?.name);
  delete req.session.pendingWebAuthnRegChallenge;
  res.json({ success: true, credential: cred });
});

router.post('/login/webauthn/options', totpLimiter, async (req, res) => {
  const userId = req.session.pendingWebAuthnUserId || req.session.userId;
  if (!userId) return res.status(401).json({ error: 'Not in WebAuthn flow' });
  const options = await createAuthenticationOptions(userId);
  req.session.pendingWebAuthnChallenge = options.challenge;
  res.json(options);
});

router.post('/login/webauthn/verify', totpLimiter, async (req, res) => {
  const userId = req.session.pendingWebAuthnUserId;
  if (!userId) return res.status(401).json({ error: 'Challenge expired' });
  await verifyAuthentication(userId, req.body, req.session.pendingWebAuthnChallenge);
  const user = await queryOne('SELECT * FROM users WHERE id = $1', [userId]);
  await regenerateSession(req);
  loadUserSession(req, user);
  applySessionLifetime(req, { remember: !!req.session.rememberDevice });
  res.json({ success: true, user: { id: user.id, email: user.email, role: user.role } });
});

router.delete('/webauthn/credentials/:id', requireWritablePlatformSession, async (req, res) => {
  const ok = await deleteCredential(req.session.userId, req.params.id);
  if (!ok) return res.status(404).json({ error: 'Not found' });
  res.json({ success: true });
});

router.get('/sessions', requirePlatformSession, async (req, res) => {
  try {
    const rows = await listUserSessions(req.session.userId);
    const sessions = sortSessions(rows.map((row) => mapSessionRow(row, req.sessionID)));
    res.json({ sessions });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

router.delete('/sessions/:sid', requireWritablePlatformSession, async (req, res) => {
  try {
    const ok = await destroyUserSessionBySid(req.session.userId, req.params.sid);
    if (!ok) return res.status(404).json({ error: 'Session not found' });
    res.json({ success: true });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

router.post('/sessions/revoke-others', requireWritablePlatformSession, async (req, res) => {
  try {
    await destroyOtherUserSessions(req.session.userId, req.sessionID);
    res.json({ success: true });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

const VALID_THEMES = new Set(['light', 'dark', 'system']);

router.put('/theme', requireWritablePlatformSession, async (req, res) => {
  try {
    const { theme, compactMode } = req.body || {};
    if (theme != null && !VALID_THEMES.has(theme)) {
      return res.status(400).json({ error: 'theme must be light, dark, or system' });
    }
    if (theme != null) {
      await query('UPDATE users SET theme = $2, updated_at = NOW() WHERE id = $1', [
        req.session.userId,
        theme
      ]);
    }
    if (compactMode != null) {
      await query('UPDATE users SET compact_mode = $2, updated_at = NOW() WHERE id = $1', [
        req.session.userId,
        !!compactMode
      ]);
    }
    const user = await queryOne(
      'SELECT theme, compact_mode FROM users WHERE id = $1',
      [req.session.userId]
    );
    res.json({
      success: true,
      theme: user?.theme || 'system',
      compactMode: !!user?.compact_mode
    });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

module.exports = router;