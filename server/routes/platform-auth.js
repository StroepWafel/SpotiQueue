const express = require('express');
const axios = require('axios');
const crypto = require('crypto');
const rateLimit = require('express-rate-limit');
const { queryOne, query } = require('../db/pool');
const { hashPassword, verifyPassword, validatePasswordStrength, DUMMY_HASH, MIN_PASSWORD_LENGTH } = require('../utils/password');
const { getAccountOrigin, getApiOrigin } = require('../utils/domains');
const {
  normalizeEmail,
  isValidEmailFormat,
  createEmailToken,
  consumeEmailToken,
  findEmailToken,
  sendPasswordResetEmail,
  issuePasswordResetLogCode,
  findPasswordResetLogCode,
  consumePasswordResetLogCode,
  isSmtpConfigured,
  PASSWORD_RESET_TTL_MS,
  PASSWORD_RESET_COOLDOWN_MS
} = require('../utils/email');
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
  isPendingTotpFresh,
  assertWebAuthnChallengeFresh,
  WEBAUTHN_CHALLENGE_TTL_MS,
  WEBAUTHN_MAX_FAILURES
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
const { bootstrapAllowed, createFirstAdmin } = require('../utils/userAdmin');
const { linkGoogleToUser, linkGithubToUser } = require('../utils/userOAuthLinks');
const { listOwnedInstances } = require('../utils/createInstance');
const { getGoogleOAuthConfig, getGithubOAuthConfig, getResolvedPlatformSetting } = require('../utils/platformSettings');
const { routeHandler, readString } = require('../utils/routeHandler');
const logger = require('../utils/logger');

const router = express.Router();
const limiterDefaults = {
  windowMs: 15 * 60 * 1000,
  standardHeaders: true,
  legacyHeaders: false,
  message: { error: 'Too many attempts. Wait a few minutes and try again.' }
};
const authLimiter = rateLimit({ ...limiterDefaults, max: 40 });
const totpLimiter = rateLimit({ ...limiterDefaults, max: 60 });
const FORGOT_GENERIC = {
  ok: true,
  message: 'If an account exists for that email, check your inbox or server logs for reset instructions.'
};
const ACCOUNT_EXISTS = {
  error: 'This SpotiQueue install already has an admin account. Sign in instead.',
  code: 'account_exists'
};
const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

function isPendingWebAuthnFresh(req) {
  const s = req.session;
  if (!s?.pendingWebAuthnUserId || !s.pendingWebAuthnAt) return false;
  if (Date.now() - s.pendingWebAuthnAt > WEBAUTHN_CHALLENGE_TTL_MS) return false;
  return (s.pendingWebAuthnFailures || 0) < WEBAUTHN_MAX_FAILURES;
}

async function startUserSession(req, user, remember) {
  await regenerateSession(req);
  loadUserSession(req, user);
  applySessionLifetime(req, { remember: !!remember });
  await saveSession(req);
}

function sessionUser(user) {
  return { id: user.id, email: user.email, role: user.role };
}

async function finishLogin(req, res, user, { remember } = {}) {
  const rememberDevice = !!remember;
  if (user.totp_enabled_at) {
    await beginTotpChallenge(req, user.id, { remember: rememberDevice });
    return res.json({ success: true, requiresTotp: true });
  }
  if (await userHasWebAuthnCredentials(user.id)) {
    await beginWebAuthnChallenge(req, user.id, { remember: rememberDevice });
    return res.json({ success: true, requiresWebAuthn: true });
  }
  await startUserSession(req, user, rememberDevice);
  return res.json({ success: true, user: sessionUser(user) });
}

async function finishOAuthLogin(req, res, user) {
  const remember = !!req.session.rememberDevice;
  if (user.totp_enabled_at) {
    await beginTotpChallenge(req, user.id, { remember });
    return res.redirect(`${getAccountOrigin()}/login/totp`);
  }
  if (await userHasWebAuthnCredentials(user.id)) {
    await beginWebAuthnChallenge(req, user.id, { remember });
    return res.redirect(`${getAccountOrigin()}/login/security-key`);
  }
  await startUserSession(req, user, remember);
  return res.redirect(`${getAccountOrigin()}/dashboard`);
}

async function sendPasswordResetForUser(user, delivery) {
  if (delivery === 'email') {
    const tokenResult = await createEmailToken(user.id, 'password_reset', {
      ttlMs: PASSWORD_RESET_TTL_MS,
      cooldownMs: PASSWORD_RESET_COOLDOWN_MS
    });
    if (!tokenResult.alreadySent) await sendPasswordResetEmail(user.email, tokenResult.token, user.id);
    return;
  }
  await issuePasswordResetLogCode(user.id);
}

router.get('/public-config', routeHandler('public_config_failed', 'Could not load configuration', async (req, res) => {
  const [google, github, smtp, rememberDays] = await Promise.all([
    getGoogleOAuthConfig(),
    getGithubOAuthConfig(),
    isSmtpConfigured(),
    getResolvedPlatformSetting('session_remember_days')
  ]);
  res.json({
    oss: true,
    accountPath: '/account',
    minPasswordLength: MIN_PASSWORD_LENGTH,
    rememberDays: parseInt(rememberDays, 10) || 30,
    resetDelivery: smtp ? 'email' : 'log',
    oauth: {
      google: !!(google.clientId && google.clientSecret),
      github: !!(github.clientId && github.clientSecret)
    }
  });
}));

router.get('/session', routeHandler('session_load_failed', 'Could not load your session', async (req, res) => {
  res.set('Cache-Control', 'no-store');
  if (!req.session?.userId) {
    return res.json({
      authenticated: false,
      bootstrapAllowed: await bootstrapAllowed(),
      pendingTotp: isPendingTotpFresh(req),
      pendingWebAuthn: isPendingWebAuthnFresh(req)
    });
  }
  const user = await queryOne(
    `SELECT id, email, role, banned_at, email_verified_at, totp_enabled_at, password_hash, theme, compact_mode FROM users WHERE id = $1`,
    [req.session.userId]
  );
  if (!user) {
    await new Promise((resolve) => req.session.destroy(() => resolve()));
    clearSessionCookie(res);
    return res.json({ authenticated: false, bootstrapAllowed: await bootstrapAllowed() });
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
}));

const createAdminAccount = routeHandler('admin_account_create_failed', 'Could not create the admin account', async (req, res) => {
  if (!(await bootstrapAllowed())) return res.status(403).json(ACCOUNT_EXISTS);
  const email = normalizeEmail(readString(req.body?.email, 254));
  const password = req.body?.password;
  if (!email || typeof password !== 'string' || !password) {
    return res.status(400).json({ error: 'Email and password are required' });
  }
  if (!isValidEmailFormat(email)) return res.status(400).json({ error: 'Invalid email address', field: 'email' });
  const strength = validatePasswordStrength(password);
  if (!strength.ok) return res.status(400).json({ error: strength.error, field: 'password' });
  const confirm = req.body?.confirmPassword;
  if (confirm !== undefined && confirm !== password) {
    return res.status(400).json({ error: 'Passwords do not match', field: 'confirmPassword' });
  }
  const passwordHash = await hashPassword(password);
  const user = await createFirstAdmin({ email, passwordHash });
  if (!user) return res.status(403).json(ACCOUNT_EXISTS);
  logger.info('admin_account_created', { userId: user.id });
  return finishLogin(req, res, user, { remember: req.body?.remember === true });
});

router.post('/register', authLimiter, createAdminAccount);
router.post('/bootstrap', authLimiter, createAdminAccount);

router.post('/login/email', authLimiter, routeHandler('login_failed', 'Could not sign in', async (req, res) => {
  const email = normalizeEmail(readString(req.body?.email, 254));
  const password = req.body?.password;
  if (!email || typeof password !== 'string' || !password) {
    return res.status(400).json({ error: 'Email and password are required' });
  }
  const user = await queryOne('SELECT * FROM users WHERE email = $1', [email]);
  if (!user) {
    await verifyPassword(password, DUMMY_HASH);
    return res.status(401).json({ error: 'Invalid email or password' });
  }
  if (!user.password_hash || !(await verifyPassword(password, user.password_hash))) {
    return res.status(401).json({ error: 'Invalid email or password' });
  }
  return finishLogin(req, res, user, { remember: req.body?.remember === true });
}));

router.post('/login/totp', totpLimiter, routeHandler('login_totp_failed', 'Could not verify the code', async (req, res) => {
  if (!isPendingTotpFresh(req)) return res.status(401).json({ error: '2FA challenge expired. Log in again.' });
  const code = readString(req.body?.code, 64).trim();
  if (!code) return res.status(400).json({ error: 'Enter your authentication code' });
  const user = await loadUserForTotp(req.session.pendingTotpUserId);
  if (!user) return res.status(403).json({ error: 'Account unavailable' });
  const result = await verifyUserTotpOrBackup(user, code);
  if (!result.ok) {
    req.session.pendingTotpFailures = (req.session.pendingTotpFailures || 0) + 1;
    return res.status(401).json({ error: 'Invalid authentication code' });
  }
  const remember = !!req.session.rememberDevice;
  if (await userHasWebAuthnCredentials(user.id)) {
    await beginWebAuthnChallenge(req, user.id, { remember });
    return res.json({ success: true, requiresWebAuthn: true });
  }
  await startUserSession(req, user, remember);
  res.json({ success: true, user: sessionUser(user) });
}));

router.post('/logout', routeHandler('logout_failed', 'Could not sign out', async (req, res) => {
  if (req.session) {
    await new Promise((resolve, reject) => req.session.destroy((err) => (err ? reject(err) : resolve())));
  }
  clearSessionCookie(res);
  res.json({ success: true });
}));

router.post('/password/forgot', authLimiter, routeHandler('password_forgot_failed', 'Could not start password reset', async (req, res) => {
  const email = normalizeEmail(readString(req.body?.email, 254));
  if (!isValidEmailFormat(email)) return res.status(400).json({ error: 'Invalid email address', field: 'email' });
  let delivery = (await isSmtpConfigured()) ? 'email' : 'log';
  const user = await queryOne('SELECT id, email, banned_at FROM users WHERE email = $1', [email]);
  if (user && !user.banned_at) {
    try {
      await sendPasswordResetForUser(user, delivery);
    } catch (err) {
      if (delivery !== 'email') throw err;
      logger.warn('password_reset_email_failed', { message: err.message });
      delivery = 'log';
      await issuePasswordResetLogCode(user.id);
    }
  }
  res.json({ ...FORGOT_GENERIC, delivery });
}));

router.post('/password/reset', authLimiter, routeHandler('password_reset_failed', 'Could not reset the password', async (req, res) => {
  const token = readString(req.body?.token, 256).trim();
  const logCode = readString(req.body?.logCode, 16).trim();
  const email = normalizeEmail(readString(req.body?.email, 254));
  const password = req.body?.password;
  const strength = validatePasswordStrength(password);
  if (!strength.ok) return res.status(400).json({ error: strength.error, field: 'password' });

  let userId = null;
  if (token) {
    const pending = await findEmailToken(token, 'password_reset');
    if (!pending) return res.status(400).json({ error: 'Invalid or expired reset link' });
    userId = pending.user_id;
  } else if (logCode && email) {
    const row = await queryOne('SELECT id FROM users WHERE email = $1', [email]);
    const pending = row ? await findPasswordResetLogCode(row.id, logCode) : null;
    if (!pending) return res.status(400).json({ error: 'Invalid or expired code', field: 'logCode' });
    userId = row.id;
  } else {
    return res.status(400).json({ error: 'Reset token or log code required' });
  }

  const user = await loadUserForTotp(userId);
  if (!user || user.banned_at) return res.status(400).json({ error: 'Account unavailable' });
  if (user.totp_enabled_at) {
    const totpCode = readString(req.body?.totpCode, 64).trim();
    if (!totpCode) {
      return res.status(401).json({ error: 'Enter your authenticator or backup code', requiresTotp: true });
    }
    const totp = await verifyUserTotpOrBackup(user, totpCode);
    if (!totp.ok) return res.status(401).json({ error: 'Invalid authentication code', requiresTotp: true });
  }

  const consumed = token
    ? await consumeEmailToken(token, 'password_reset')
    : await consumePasswordResetLogCode(userId, logCode);
  if (!consumed) return res.status(400).json({ error: 'This reset request was already used' });

  const passwordHash = await hashPassword(password);
  await query('UPDATE users SET password_hash = $2, updated_at = NOW() WHERE id = $1', [userId, passwordHash]);
  await destroyUserSessions(userId);
  if (req.session?.userId === userId) {
    await new Promise((resolve) => req.session.destroy(() => resolve()));
    clearSessionCookie(res);
  }
  res.json({ success: true });
}));

router.post('/password/change', requireWritablePlatformSession, authLimiter, routeHandler('password_change_failed', 'Could not change the password', async (req, res) => {
  const newPassword = req.body?.newPassword;
  const strength = validatePasswordStrength(newPassword);
  if (!strength.ok) return res.status(400).json({ error: strength.error, field: 'newPassword' });
  const user = await loadUserForTotp(req.session.userId);
  if (!user) return res.status(401).json({ error: 'Not authenticated' });
  if (user.password_hash && !(await verifyPassword(req.body?.currentPassword, user.password_hash))) {
    return res.status(400).json({ error: 'Current password is incorrect', field: 'currentPassword' });
  }
  if (user.totp_enabled_at) {
    const totp = await verifyUserTotpOrBackup(user, readString(req.body?.totpCode, 64).trim());
    if (!totp.ok) return res.status(400).json({ error: 'Invalid authentication code', field: 'totpCode' });
  }
  const passwordHash = await hashPassword(newPassword);
  await query('UPDATE users SET password_hash = $2, updated_at = NOW() WHERE id = $1', [user.id, passwordHash]);
  const remember = !!req.session.rememberDevice;
  await destroyUserSessions(user.id);
  await startUserSession(req, user, remember);
  res.json({ success: true });
}));

function googleRedirectUri(google) {
  return google.redirectUri || `${getApiOrigin()}/api/platform/google/callback`;
}

function githubRedirectUri(github) {
  return github.platformRedirectUri || `${getApiOrigin()}/api/platform/github/callback`;
}

router.get('/google/login', authLimiter, routeHandler('google_login_failed', 'Could not start Google sign-in', async (req, res) => {
  const google = await getGoogleOAuthConfig();
  if (!google.clientId || !google.clientSecret) return res.status(400).json({ error: 'Google OAuth not configured' });
  const state = crypto.randomBytes(16).toString('hex');
  req.session.googleOAuthState = state;
  req.session.rememberDevice = req.query.remember === '1';
  await saveSession(req);
  const authUrl =
    `https://accounts.google.com/o/oauth2/v2/auth?client_id=${encodeURIComponent(google.clientId)}` +
    `&redirect_uri=${encodeURIComponent(googleRedirectUri(google))}&response_type=code&scope=openid%20email%20profile` +
    `&state=${state}&prompt=select_account`;
  res.json({ authUrl });
}));

router.get('/google/callback', async (req, res) => {
  const fail = (code) => res.redirect(`${getAccountOrigin()}/login?error=${code}`);
  try {
    const { code, state } = req.query;
    if (!state || state !== req.session.googleOAuthState) return fail('google_auth_failed');
    delete req.session.googleOAuthState;
    if (typeof code !== 'string' || !code) return fail('google_auth_failed');
    const google = await getGoogleOAuthConfig();
    const tokenRes = await axios.post(
      'https://oauth2.googleapis.com/token',
      new URLSearchParams({
        code,
        client_id: google.clientId,
        client_secret: google.clientSecret,
        redirect_uri: googleRedirectUri(google),
        grant_type: 'authorization_code'
      }),
      { headers: { 'Content-Type': 'application/x-www-form-urlencoded' } }
    );
    const userRes = await axios.get('https://www.googleapis.com/oauth2/v2/userinfo', {
      headers: { Authorization: `Bearer ${tokenRes.data.access_token}` }
    });
    const googleId = String(userRes.data.id || '');
    const email = normalizeEmail(userRes.data.email);
    let user = googleId ? await queryOne('SELECT * FROM users WHERE google_id = $1', [googleId]) : null;
    if (!user && email && userRes.data.verified_email === true) {
      const match = await queryOne('SELECT * FROM users WHERE email = $1 AND google_id IS NULL', [email]);
      if (match) {
        await linkGoogleToUser(match.id, { googleId, googleUsername: email, googleAvatar: userRes.data.picture || null });
        user = match;
      }
    }
    if (!user) return fail('no_account');
    return await finishOAuthLogin(req, res, user);
  } catch (err) {
    logger.error('platform_google_oauth_failed', logger.errorFields(err));
    if (!res.headersSent) return fail('google_auth_failed');
  }
});

router.get('/github/login', authLimiter, routeHandler('github_login_failed', 'Could not start GitHub sign-in', async (req, res) => {
  const github = await getGithubOAuthConfig();
  if (!github.clientId || !github.clientSecret) return res.status(400).json({ error: 'GitHub OAuth not configured' });
  const state = crypto.randomBytes(16).toString('hex');
  req.session.githubOAuthLoginState = state;
  req.session.rememberDevice = req.query.remember === '1';
  await saveSession(req);
  const authUrl =
    `https://github.com/login/oauth/authorize?client_id=${encodeURIComponent(github.clientId)}` +
    `&redirect_uri=${encodeURIComponent(githubRedirectUri(github))}&scope=read:user%20user:email&state=${state}`;
  res.json({ authUrl });
}));

router.get('/github/callback', async (req, res) => {
  const fail = (code) => res.redirect(`${getAccountOrigin()}/login?error=${code}`);
  try {
    const { code, state } = req.query;
    if (!state || state !== req.session.githubOAuthLoginState) return fail('github_auth_failed');
    delete req.session.githubOAuthLoginState;
    if (typeof code !== 'string' || !code) return fail('github_auth_failed');
    const github = await getGithubOAuthConfig();
    const tokenRes = await axios.post(
      'https://github.com/login/oauth/access_token',
      { client_id: github.clientId, client_secret: github.clientSecret, code, redirect_uri: githubRedirectUri(github) },
      { headers: { Accept: 'application/json' } }
    );
    const accessToken = tokenRes.data.access_token;
    if (!accessToken) return fail('github_auth_failed');
    const headers = { Authorization: `Bearer ${accessToken}`, Accept: 'application/vnd.github+json' };
    const userRes = await axios.get('https://api.github.com/user', { headers });
    const githubId = String(userRes.data.id || '');
    let user = githubId ? await queryOne('SELECT * FROM users WHERE github_id = $1', [githubId]) : null;
    if (!user) {
      const emailRes = await axios.get('https://api.github.com/user/emails', { headers });
      const primary = (emailRes.data || []).find((e) => e.primary && e.verified);
      const email = normalizeEmail(primary?.email);
      const match = email ? await queryOne('SELECT * FROM users WHERE email = $1 AND github_id IS NULL', [email]) : null;
      if (match) {
        await linkGithubToUser(match.id, {
          githubId,
          githubUsername: userRes.data.login,
          githubAvatar: userRes.data.avatar_url
        });
        user = match;
      }
    }
    if (!user) return fail('no_account');
    return await finishOAuthLogin(req, res, user);
  } catch (err) {
    logger.error('platform_github_oauth_failed', logger.errorFields(err));
    if (!res.headersSent) return fail('github_auth_failed');
  }
});

router.get('/totp/status', requirePlatformSession, routeHandler('totp_status_failed', 'Could not load 2FA status', async (req, res) => {
  const user = await loadUserForTotp(req.session.userId);
  res.json({ enabled: !!user?.totp_enabled_at });
}));

router.post('/totp/setup', requireWritablePlatformSession, routeHandler('totp_setup_failed', 'Could not start 2FA setup', async (req, res) => {
  if (req.user.totp_enabled_at) return res.status(409).json({ error: '2FA is already enabled' });
  const secret = generateTotpSecret();
  req.session.pendingTotpSecret = secret;
  await saveSession(req);
  res.json({ secret, otpauthUrl: otpauthUrl(req.user.email, secret) });
}));

router.post('/totp/enable', requireWritablePlatformSession, totpLimiter, routeHandler('totp_enable_failed', 'Could not enable 2FA', async (req, res) => {
  const secret = req.session.pendingTotpSecret;
  if (!secret) return res.status(400).json({ error: 'Start 2FA setup again' });
  if (!verifyTotp(secret, readString(req.body?.code, 16))) {
    return res.status(400).json({ error: 'Invalid code' });
  }
  const backupCodes = generateBackupCodes();
  await enableUserTotp(req.session.userId, secret, backupCodes);
  delete req.session.pendingTotpSecret;
  res.json({ success: true, backupCodes });
}));

router.post('/totp/disable', requireWritablePlatformSession, totpLimiter, routeHandler('totp_disable_failed', 'Could not disable 2FA', async (req, res) => {
  const user = await loadUserForTotp(req.session.userId);
  const totp = await verifyUserTotpOrBackup(user, readString(req.body?.code, 64).trim());
  if (!totp.ok) return res.status(400).json({ error: 'Invalid authentication code' });
  await disableUserTotp(req.session.userId);
  res.json({ success: true });
}));

router.get('/webauthn/credentials', requirePlatformSession, routeHandler('webauthn_list_failed', 'Could not load security keys', async (req, res) => {
  res.json({ credentials: await listCredentialsForUser(req.session.userId) });
}));

router.post('/webauthn/register/options', requireWritablePlatformSession, routeHandler('webauthn_options_failed', 'Could not start security key setup', async (req, res) => {
  const user = await queryOne('SELECT * FROM users WHERE id = $1', [req.session.userId]);
  const options = await createRegistrationOptions(user);
  req.session.pendingWebAuthnRegChallenge = options.challenge;
  await saveSession(req);
  res.json(options);
}));

router.post('/webauthn/register/verify', requireWritablePlatformSession, routeHandler('webauthn_register_failed', 'Could not add the security key', async (req, res) => {
  const expected = req.session.pendingWebAuthnRegChallenge;
  if (!expected) return res.status(400).json({ error: 'Start security key setup again' });
  const credential = req.body?.credential || req.body;
  if (!credential || typeof credential !== 'object' || !credential.id) {
    return res.status(400).json({ error: 'Security key response required' });
  }
  const user = await queryOne('SELECT * FROM users WHERE id = $1', [req.session.userId]);
  delete req.session.pendingWebAuthnRegChallenge;
  try {
    const cred = await verifyAndStoreRegistration(user, credential, expected, readString(req.body?.name, 64));
    res.json({ success: true, credential: cred });
  } catch (err) {
    if (err.code) throw err;
    res.status(400).json({ error: err.message || 'Could not verify security key' });
  }
}));

router.post('/login/webauthn/options', totpLimiter, routeHandler('webauthn_login_options_failed', 'Could not start security key sign-in', async (req, res) => {
  if (!isPendingWebAuthnFresh(req)) return res.status(401).json({ error: 'Security key challenge expired. Log in again.' });
  const options = await createAuthenticationOptions(req.session.pendingWebAuthnUserId);
  req.session.pendingWebAuthnChallenge = options.challenge;
  await saveSession(req);
  res.json(options);
}));

router.post('/login/webauthn/verify', totpLimiter, routeHandler('webauthn_login_failed', 'Could not verify the security key', async (req, res) => {
  assertWebAuthnChallengeFresh(req);
  const userId = req.session.pendingWebAuthnUserId;
  const expected = req.session.pendingWebAuthnChallenge;
  if (!isPendingWebAuthnFresh(req) || !expected) return res.status(401).json({ error: 'Challenge expired' });
  delete req.session.pendingWebAuthnChallenge;
  const credential = req.body?.credential || req.body;
  try {
    await verifyAuthentication(userId, credential, expected);
  } catch (err) {
    if (err.code) throw err;
    req.session.pendingWebAuthnFailures = (req.session.pendingWebAuthnFailures || 0) + 1;
    return res.status(401).json({ error: err.message || 'Security key verification failed' });
  }
  const user = await queryOne('SELECT * FROM users WHERE id = $1', [userId]);
  if (!user) return res.status(403).json({ error: 'Account unavailable' });
  await startUserSession(req, user, !!req.session.rememberDevice);
  res.json({ success: true, user: sessionUser(user) });
}));

router.delete('/webauthn/credentials/:id', requireWritablePlatformSession, routeHandler('webauthn_delete_failed', 'Could not remove the security key', async (req, res) => {
  if (!UUID_RE.test(String(req.params.id))) return res.status(400).json({ error: 'Invalid security key id' });
  const ok = await deleteCredential(req.session.userId, req.params.id);
  if (!ok) return res.status(404).json({ error: 'Not found' });
  res.json({ success: true });
}));

router.get('/sessions', requirePlatformSession, routeHandler('sessions_list_failed', 'Could not load sessions', async (req, res) => {
  const rows = await listUserSessions(req.session.userId);
  const sessions = sortSessions(rows.map((row) => mapSessionRow(row, req.sessionID)));
  res.json({ sessions });
}));

router.delete('/sessions/:sid', requireWritablePlatformSession, routeHandler('session_revoke_failed', 'Could not revoke the session', async (req, res) => {
  const sid = readString(req.params.sid, 256);
  if (!sid) return res.status(400).json({ error: 'Invalid session id' });
  if (sid === req.sessionID) return res.status(400).json({ error: 'Use Log out to end this session' });
  const ok = await destroyUserSessionBySid(req.session.userId, sid);
  if (!ok) return res.status(404).json({ error: 'Session not found' });
  res.json({ success: true });
}));

router.post('/sessions/revoke-others', requireWritablePlatformSession, routeHandler('sessions_revoke_failed', 'Could not sign out other devices', async (req, res) => {
  await destroyOtherUserSessions(req.session.userId, req.sessionID);
  res.json({ success: true });
}));

const VALID_THEMES = new Set(['light', 'dark', 'system']);

router.put('/theme', requireWritablePlatformSession, routeHandler('theme_save_failed', 'Could not save theme', async (req, res) => {
  const { theme, compactMode } = req.body || {};
  if (theme != null && !VALID_THEMES.has(theme)) {
    return res.status(400).json({ error: 'theme must be light, dark, or system' });
  }
  if (compactMode != null && typeof compactMode !== 'boolean') {
    return res.status(400).json({ error: 'compactMode must be a boolean' });
  }
  const user = await queryOne(
    `UPDATE users SET theme = COALESCE($2, theme), compact_mode = COALESCE($3, compact_mode), updated_at = NOW()
     WHERE id = $1 RETURNING theme, compact_mode`,
    [req.session.userId, theme ?? null, compactMode ?? null]
  );
  res.json({
    success: true,
    theme: user?.theme || 'system',
    compactMode: !!user?.compact_mode
  });
}));

module.exports = router;
