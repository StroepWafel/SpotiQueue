const session = require('express-session');
const pgSession = require('connect-pg-simple')(session);
const { getPool } = require('./db/pool');
const { isHardenedRuntime, allowInsecureDev } = require('./utils/runtime');
const { getSessionCookieOptions, markConfiguredHttpsOrigin, SESSION_COOKIE_NAME } = require('./utils/sessionCookies');

let ephemeralDevSessionSecret = null;

function resolveSessionSecret() {
  const hardened = isHardenedRuntime();
  const secret = process.env.SESSION_SECRET;
  if (hardened && !secret) throw new Error('SESSION_SECRET is required in hardened runtime');
  if (!secret && !allowInsecureDev()) {
    throw new Error('SESSION_SECRET is required (set ALLOW_INSECURE_DEV=1 for local insecure development)');
  }
  if (secret) return secret;
  if (!ephemeralDevSessionSecret) {
    ephemeralDevSessionSecret = require('crypto').randomBytes(48).toString('hex');
    console.warn('[spotiqueue] ephemeral SESSION_SECRET for this process');
  }
  return ephemeralDevSessionSecret;
}

function createSessionMiddleware(cookieName = SESSION_COOKIE_NAME, { store } = {}) {
  const cookieOpts = getSessionCookieOptions();
  const handler = session({
    store: store || new pgSession({
      pool: getPool(),
      tableName: 'sessions',
      createTableIfMissing: true
    }),
    secret: resolveSessionSecret(),
    resave: false,
    saveUninitialized: false,
    name: cookieName,
    cookie: {
      secure: cookieOpts.secure,
      httpOnly: cookieOpts.httpOnly,
      sameSite: cookieOpts.sameSite,
      maxAge: 24 * 60 * 60 * 1000,
      path: cookieOpts.path
    }
  });
  return (req, res, next) => {
    markConfiguredHttpsOrigin(req);
    handler(req, res, next);
  };
}

module.exports = { createSessionMiddleware, resolveSessionSecret };