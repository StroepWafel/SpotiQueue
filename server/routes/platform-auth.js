const express = require('express');
const axios = require('axios');
const rateLimit = require('express-rate-limit');
const { queryOne, query } = require('../db/pool');
const { hashPassword, verifyPassword, validatePasswordStrength, DUMMY_HASH, MIN_PASSWORD_LENGTH } = require('../utils/password');
const { getAccountOrigin, resolveSafeClientNext } = require('../utils/domains');
const { startOAuth, fetchOAuthProfile } = require('../utils/oauthProviders');
const {
  normalizeEmail,
  isValidEmailFormat,
  createEmailToken,
  discardEmailToken,
  consumeEmailToken,
  findEmailToken,
  sendPasswordResetEmail,
  issuePasswordResetLogCode,
  findPasswordResetLogCode,
  consumePasswordResetLogCode,
  isSmtpConfigured,
  invalidatePasswordResets,
  recordPasswordResetLogCodeFailure,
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
  clearWebAuthnChallenge,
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
const { accountProfile, linkProviderToUser, refreshProviderProfile } = require('../utils/userOAuthLinks');
const { resolvePendingTotpChallenge, sessionTotpToken, clearPendingTotpSession } = require('../utils/pendingTotpToken');
const { checkReauth } = require('../utils/reauth');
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
const passwordResetLimiter = rateLimit({ ...limiterDefaults, max: 20 });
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
    const totpChallenge = await beginTotpChallenge(req, user.id, { remember: rememberDevice });
    return res.json({ success: true, requiresTotp: true, totpChallenge });
  }
  if (await userHasWebAuthnCredentials(user.id)) {
    await beginWebAuthnChallenge(req, user.id, { remember: rememberDevice });
    return res.json({ success: true, requiresWebAuthn: true });
  }
  await startUserSession(req, user, rememberDevice);
  return res.json({ success: true, user: sessionUser(user) });
}

/** Map a stored return path onto the login page's `next` or `admin` parameter. */
function loginReturnParams(returnTo) {
  const params = new URLSearchParams();
  const safe = resolveSafeClientNext(returnTo);
  if (!safe) return params;
  if (/^\/account(\/|\?|#|$)/.test(safe)) params.set('next', safe.slice('/account'.length) || '/');
  else if (/^\/[^/]+\/admin(\/|\?|#|$)/.test(safe)) params.set('admin', safe);
  return params;
}

function loginUrl(path, params) {
  const qs = params.toString();
  return `${getAccountOrigin()}${path}${qs ? `?${qs}` : ''}`;
}

async function finishOAuthLogin(req, res, user, { remember, returnTo }) {
  const params = loginReturnParams(returnTo);
  if (user.totp_enabled_at) {
    params.set('totpChallenge', await beginTotpChallenge(req, user.id, { remember }));
    return res.redirect(loginUrl('/login/totp', params));
  }
  if (await userHasWebAuthnCredentials(user.id)) {
    await beginWebAuthnChallenge(req, user.id, { remember });
    return res.redirect(loginUrl('/login/security-key', params));
  }
  await startUserSession(req, user, remember);
  if ([...params].length) return res.redirect(loginUrl('/login', params));
  return res.redirect(`${getAccountOrigin()}/dashboard`);
}

const resetRequests = new Map();

/** Run reset requests for one user in turn so only the latest link or code stays valid. */
function queueResetRequest(userId, fn) {
  const next = (resetRequests.get(userId) || Promise.resolve()).catch(() => {}).then(fn);
  resetRequests.set(userId, next);
  next.catch(() => {}).finally(() => {
    if (resetRequests.get(userId) === next) resetRequests.delete(userId);
  });
  return next;
}

async function sendPasswordResetForUser(user, delivery) {
  if (delivery === 'email') {
    const tokenResult = await createEmailToken(user.id, 'password_reset', {
      ttlMs: PASSWORD_RESET_TTL_MS,
      cooldownMs: PASSWORD_RESET_COOLDOWN_MS
    });
    if (tokenResult.alreadySent) return;
    await query('UPDATE password_reset_log_codes SET used_at = NOW() WHERE user_id = $1 AND used_at IS NULL', [user.id]);
    try {
      await sendPasswordResetEmail(user.email, tokenResult.token, user.id);
    } catch (err) {
      await discardEmailToken(tokenResult.token);
      throw err;
    }
    return { code: null };
  }
  return issuePasswordResetLogCode(user.id);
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
    const totpChallenge = isPendingTotpFresh(req) ? sessionTotpToken(req) : null;
    return res.json({
      authenticated: false,
      bootstrapAllowed: await bootstrapAllowed(),
      pendingTotp: !!totpChallenge,
      pendingWebAuthn: isPendingWebAuthnFresh(req),
      ...(totpChallenge ? { totpChallenge } : {})
    });
  }
  const user = await queryOne(
    `SELECT id, email, role, banned_at, email_verified_at, totp_enabled_at, password_hash, theme, compact_mode, last_seen_release_notes_version FROM users WHERE id = $1`,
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
      compactMode: !!user.compact_mode,
      lastSeenReleaseNotesVersion: user.last_seen_release_notes_version || null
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
  const challenge = resolvePendingTotpChallenge(req);
  if (!challenge.ok) return res.status(challenge.status).json({ error: challenge.error, code: 'challenge_expired' });
  const code = readString(req.body?.code, 64).trim();
  if (!code) return res.status(400).json({ error: 'Enter your authentication code' });
  const user = await loadUserForTotp(challenge.userId);
  if (!user) return res.status(403).json({ error: 'Account unavailable' });
  const result = await verifyUserTotpOrBackup(user, code);
  if (!result.ok) {
    if (challenge.recordFailure()) {
      return res.status(429).json({ error: 'Too many invalid codes. Log in again.', code: 'challenge_expired' });
    }
    logger.warn('platform_totp_failed', { ...logger.requestFields(req), userId: user.id });
    return res.status(401).json({ error: 'Invalid authentication code' });
  }
  if (!challenge.consume()) {
    return res.status(401).json({ error: '2FA challenge expired. Log in again.', code: 'challenge_expired' });
  }
  const { remember } = challenge;
  if (await userHasWebAuthnCredentials(user.id)) {
    await beginWebAuthnChallenge(req, user.id, { remember });
    return res.json({ success: true, requiresWebAuthn: true });
  }
  await startUserSession(req, user, remember);
  res.json({ success: true, user: sessionUser(user) });
}));

/** Abandon a pending second-factor step so the user can start over. */
router.post('/login/cancel', routeHandler('login_cancel_failed', 'Could not cancel sign-in', async (req, res) => {
  const challenge = resolvePendingTotpChallenge(req);
  if (challenge.ok) challenge.consume();
  clearPendingTotpSession(req);
  if (req.session) clearWebAuthnChallenge(req);
  res.json({ success: true });
}));

router.post('/logout', routeHandler('logout_failed', 'Could not sign out', async (req, res) => {
  if (req.session) {
    await new Promise((resolve, reject) => req.session.destroy((err) => (err ? reject(err) : resolve())));
  }
  clearSessionCookie(res);
  res.json({ success: true });
}));

router.post('/password/forgot', passwordResetLimiter, routeHandler('password_forgot_failed', 'Could not start password reset', async (req, res) => {
  const email = normalizeEmail(readString(req.body?.email, 254));
  if (!isValidEmailFormat(email)) return res.status(400).json({ error: 'Invalid email address', field: 'email' });
  let delivery = (await isSmtpConfigured()) ? 'email' : 'log';
  const user = await queryOne('SELECT id, email, banned_at FROM users WHERE email = $1', [email]);
  if (user && !user.banned_at) {
    const failure = await queueResetRequest(user.id, async () => {
      let result;
      try {
        result = await sendPasswordResetForUser(user, delivery);
      } catch (err) {
        if (delivery !== 'email') throw err;
        if (err.code === 'email_daily_limit') return err;
        logger.warn('password_reset_email_failed', { message: err.message });
        delivery = 'log';
        result = await issuePasswordResetLogCode(user.id);
      }
      if (delivery === 'log' && !result.code) {
        return Object.assign(new Error('Too many reset codes were created in the last hour. Try again later.'), { code: 'reset_code_limit' });
      }
      return null;
    });
    if (failure) return res.status(429).json({ error: failure.message, code: failure.code });
  }
  res.json({ ...FORGOT_GENERIC, delivery });
}));

router.post('/password/reset', passwordResetLimiter, routeHandler('password_reset_failed', 'Could not reset the password', async (req, res) => {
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
    if (!totp.ok) {
      if (!token) await recordPasswordResetLogCodeFailure(userId);
      return res.status(401).json({ error: 'Invalid authentication code', requiresTotp: true });
    }
  }

  const consumed = token
    ? await consumeEmailToken(token, 'password_reset')
    : await consumePasswordResetLogCode(userId, logCode);
  if (!consumed) return res.status(400).json({ error: 'This reset request was already used' });

  const passwordHash = await hashPassword(password);
  await query('UPDATE users SET password_hash = $2, updated_at = NOW() WHERE id = $1', [userId, passwordHash]);
  await invalidatePasswordResets(userId);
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
  await invalidatePasswordResets(user.id);
  const remember = !!req.session.rememberDevice;
  await destroyUserSessions(user.id);
  await startUserSession(req, user, remember);
  res.json({ success: true, set: !user.password_hash });
}));

const flag = (value) => value === '1' || value === 'true';

async function startAccountLink(req, res, provider) {
  const authUrl = await startOAuth(res, { provider, flow: 'link', userId: req.session.userId });
  logger.info(`account_${provider}_link_start`, { ...logger.requestFields(req), userId: req.session.userId });
  res.json({ authUrl });
}

router.get('/google/login', (req, res, next) => {
  if (!flag(req.query.link)) return next();
  if (!req.session?.userId) return res.status(401).json({ error: 'Sign in before linking Google', authenticated: false });
  const start = routeHandler('google_link_failed', 'Could not start linking Google', (rq, rs) => startAccountLink(rq, rs, 'google'));
  return requireWritablePlatformSession(req, res, (err) => (err ? next(err) : start(req, res, next)));
});

for (const provider of ['google', 'github']) {
  router.get(`/${provider}/login`, authLimiter, routeHandler(`${provider}_login_failed`, 'Could not start sign-in', async (req, res) => {
    const authUrl = await startOAuth(res, {
      provider,
      flow: 'account',
      remember: flag(req.query.remember),
      returnTo: readString(req.query.next, 2048)
    });
    res.json({ authUrl });
  }));
}

async function resolveGithubVerifiedEmail(headers) {
  try {
    const emailRes = await axios.get('https://api.github.com/user/emails', { headers, timeout: 10000 });
    const emails = Array.isArray(emailRes.data) ? emailRes.data : [];
    const match = emails.find((e) => e.primary && e.verified && e.email) || emails.find((e) => e.verified && e.email);
    return match ? String(match.email) : null;
  } catch (err) {
    logger.warn('github_emails_fetch_failed', logger.errorFields(err));
    return null;
  }
}

async function completeAccountLink(req, res, oauth) {
  const { provider } = oauth;
  const panel = `${getAccountOrigin()}/settings?p=linked-services&s=${provider}`;
  const fail = (code) => res.redirect(`${panel}&error=${code}`);
  if (!req.session?.userId || String(req.session.userId) !== String(oauth.user_id)) {
    return res.redirect(`${getAccountOrigin()}/login?error=${provider}_link_failed`);
  }
  try {
    const user = await queryOne('SELECT banned_at FROM users WHERE id = $1', [oauth.user_id]);
    const code = readString(req.query.code, 2048);
    if (!user || user.banned_at || !code) return fail(`${provider}_link_failed`);
    const result = await fetchOAuthProfile(provider, code, oauth.redirect_uri);
    if (!result) return fail(`${provider}_link_failed`);
    if (provider === 'google' && result.profile.verified_email !== true) return fail('google_email_unverified');
    const linked = await linkProviderToUser(oauth.user_id, provider, accountProfile(provider, result.profile));
    if (!linked.ok) return fail(linked.reason === 'conflict' ? `${provider}_already_linked` : `${provider}_link_failed`);
    logger.info(`account_${provider}_linked`, { ...logger.requestFields(req), userId: oauth.user_id });
    return res.redirect(`${panel}&linked=${provider}`);
  } catch (err) {
    logger.error(`account_${provider}_link_failed`, logger.errorFields(err));
    if (!res.headersSent) return fail(`${provider}_link_failed`);
  }
}

/** Finish account sign-in or linking from the shared /api/oauth/{provider}/callback route. */
async function completeAccountOAuth(req, res, oauth) {
  if (oauth.flow === 'link') return completeAccountLink(req, res, oauth);
  const provider = oauth.provider;
  const fail = (code) => {
    const params = loginReturnParams(oauth.return_to);
    params.set('error', code);
    return res.redirect(loginUrl('/login', params));
  };
  try {
    const code = readString(req.query.code, 2048);
    if (!code) return fail(`${provider}_auth_failed`);
    const result = await fetchOAuthProfile(provider, code, oauth.redirect_uri);
    if (!result) return fail(`${provider}_auth_failed`);
    const email = provider === 'google'
      ? (result.profile.verified_email === true ? result.profile.email : null)
      : await resolveGithubVerifiedEmail(result.headers);
    if (!email) return fail(`${provider}_email_unverified`);
    if (!isValidEmailFormat(email)) return fail(`${provider}_auth_failed`);
    const profile = accountProfile(provider, result.profile);
    const user = await queryOne(`SELECT * FROM users WHERE ${provider}_id = $1`, [profile.id]);
    if (!user) return fail('no_account');
    await refreshProviderProfile(user.id, provider, profile);
    return await finishOAuthLogin(req, res, user, { remember: !!oauth.remember, returnTo: oauth.return_to });
  } catch (err) {
    logger.error(`platform_${provider}_oauth_failed`, logger.errorFields(err));
    if (!res.headersSent) return fail(`${provider}_auth_failed`);
  }
}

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
  if (!user?.totp_enabled_at) return res.status(400).json({ error: '2FA is not enabled' });
  const denied = await checkReauth(user, req.body);
  if (denied) return res.status(401).json(denied);
  await disableUserTotp(user.id);
  const remember = !!req.session.rememberDevice;
  await destroyUserSessions(user.id);
  await startUserSession(req, user, remember);
  logger.info('totp_disabled', { ...logger.requestFields(req), userId: user.id });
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
    logger.warn('webauthn_register_verify_failed', { ...logger.requestFields(req), ...logger.errorFields(err) });
    res.status(err.status || 400).json({ error: err.message || 'Could not verify security key' });
  }
}));

router.post('/login/webauthn/options', totpLimiter, routeHandler('webauthn_login_options_failed', 'Could not start security key sign-in', async (req, res) => {
  assertWebAuthnChallengeFresh(req);
  const options = await createAuthenticationOptions(req.session.pendingWebAuthnUserId);
  req.session.pendingWebAuthnChallenge = options.challenge;
  await saveSession(req);
  res.json(options);
}));

router.post('/login/webauthn/verify', totpLimiter, routeHandler('webauthn_login_failed', 'Could not verify the security key', async (req, res) => {
  assertWebAuthnChallengeFresh(req);
  const userId = req.session.pendingWebAuthnUserId;
  const expected = req.session.pendingWebAuthnChallenge;
  if (!expected) return res.status(400).json({ error: 'Request a security key challenge first' });
  delete req.session.pendingWebAuthnChallenge;
  const credential = req.body?.credential || req.body;
  try {
    await verifyAuthentication(userId, credential, expected);
  } catch (err) {
    req.session.pendingWebAuthnFailures = (req.session.pendingWebAuthnFailures || 0) + 1;
    logger.warn('platform_webauthn_failed', { ...logger.requestFields(req), userId, ...logger.errorFields(err) });
    return res.status(401).json({ error: err.message || 'Security key verification failed' });
  }
  const user = await queryOne('SELECT * FROM users WHERE id = $1', [userId]);
  if (!user) return res.status(403).json({ error: 'Account unavailable' });
  await startUserSession(req, user, !!req.session.rememberDevice);
  res.json({ success: true, user: sessionUser(user) });
}));

router.delete('/webauthn/credentials/:id', requireWritablePlatformSession, totpLimiter, routeHandler('webauthn_delete_failed', 'Could not remove the security key', async (req, res) => {
  if (!UUID_RE.test(String(req.params.id))) return res.status(400).json({ error: 'Invalid security key id' });
  const user = await loadUserForTotp(req.session.userId);
  if (!user) return res.status(403).json({ error: 'Account unavailable' });
  const denied = await checkReauth(user, req.body);
  if (denied) return res.status(401).json(denied);
  const ok = await deleteCredential(user.id, req.params.id);
  if (!ok) return res.status(404).json({ error: 'Security key not found' });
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
module.exports.completeAccountOAuth = completeAccountOAuth;
module.exports.startAccountLink = startAccountLink;
module.exports.reauthLimiter = totpLimiter;
