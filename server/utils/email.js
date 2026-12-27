const nodemailer = require('nodemailer');
const crypto = require('crypto');
const { queryOne, query } = require('../db/pool');
const { hashToken, hashShortCode } = require('./encryption');
const { isHardenedRuntime } = require('./runtime');
const { getAccountOrigin, getPublicOrigin } = require('./domains');
const { getSmtpConfig } = require('./platformSettings');
const logger = require('./logger');

const TOKEN_TTL_MS = 24 * 60 * 60 * 1000;
const PASSWORD_RESET_TTL_MS = 60 * 60 * 1000;
const PASSWORD_RESET_COOLDOWN_MS = 2 * 60 * 1000;
const LOG_RESET_CODE_TTL_MS = 2 * 60 * 1000;

const EMAIL_RE = /^[a-z0-9.!#$%&'*+/=?^_`{|}~-]+@[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?(?:\.[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?)+$/i;

function normalizeEmail(email) {
  if (email == null) return '';
  return String(email).trim().toLowerCase();
}

function isValidEmailFormat(email) {
  const normalized = normalizeEmail(email);
  if (!normalized || normalized.length > 254) return false;
  return EMAIL_RE.test(normalized);
}

let transporter = null;
let transporterKey = '';

async function getTransporter() {
  const smtp = await getSmtpConfig();
  const key = `${smtp.host}|${smtp.port}|${smtp.user}|${smtp.pass}`;
  if (transporter && transporterKey === key) return transporter;
  transporter = null;
  transporterKey = key;
  if (!smtp.host) return null;
  transporter = nodemailer.createTransport({
    host: smtp.host,
    port: smtp.port,
    secure: smtp.port === 465,
    auth: smtp.user ? { user: smtp.user, pass: smtp.pass } : undefined
  });
  return transporter;
}

async function isSmtpConfigured() {
  const smtp = await getSmtpConfig();
  return !!smtp.host;
}

/** Live SMTP connectivity check for GET /api/status. */
async function verifySmtpConnection() {
  if (!(await isSmtpConfigured())) return { configured: false, ok: true, skipped: true };
  const start = Date.now();
  try {
    const t = await getTransporter();
    if (!t) return { configured: false, ok: true, skipped: true };
    await t.verify();
    return { configured: true, ok: true, latencyMs: Date.now() - start };
  } catch (err) {
    return { configured: true, ok: false, latencyMs: Date.now() - start, message: err.message || 'SMTP verify failed' };
  }
}

async function createEmailToken(userId, purpose, { ttlMs = TOKEN_TTL_MS, cooldownMs = null } = {}) {
  if (cooldownMs != null) {
    const recent = await queryOne(
      `SELECT id, created_at FROM email_tokens WHERE user_id = $1 AND purpose = $2 ORDER BY created_at DESC LIMIT 1`,
      [userId, purpose]
    );
    if (recent) {
      const elapsed = Date.now() - new Date(recent.created_at).getTime();
      if (elapsed < cooldownMs) {
        return { alreadySent: true, retryAfter: Math.max(1, Math.ceil((cooldownMs - elapsed) / 1000)), token: null };
      }
    }
  }
  const token = crypto.randomBytes(32).toString('hex');
  const tokenHash = hashToken(token);
  const expiresAt = new Date(Date.now() + ttlMs);
  await query(
    `INSERT INTO email_tokens (user_id, purpose, token_hash, expires_at) VALUES ($1, $2, $3, $4)`,
    [userId, purpose, tokenHash, expiresAt]
  );
  return { alreadySent: false, token, expiresAt };
}

async function consumeEmailToken(rawToken, purpose) {
  if (!rawToken) return null;
  const tokenHash = hashToken(String(rawToken).trim());
  return queryOne(
    `UPDATE email_tokens SET used_at = NOW()
     WHERE token_hash = $1 AND purpose = $2 AND used_at IS NULL AND expires_at > NOW()
     RETURNING *`,
    [tokenHash, purpose]
  );
}

async function findEmailToken(rawToken, purpose) {
  if (!rawToken) return null;
  const tokenHash = hashToken(String(rawToken).trim());
  return queryOne(
    `SELECT * FROM email_tokens WHERE token_hash = $1 AND purpose = $2 AND used_at IS NULL AND expires_at > NOW() LIMIT 1`,
    [tokenHash, purpose]
  );
}

async function sendMail({ to, subject, text, html, userId = null }) {
  const transport = await getTransporter();
  const smtp = await getSmtpConfig();
  const from = smtp.from || smtp.user || 'noreply@localhost';
  if (!transport) {
    logger.warn('email_skipped_no_smtp', { to, subject });
    return { skipped: true };
  }
  await transport.sendMail({ from, to, subject, text, html });
  logger.info('email_sent', { to, subject, userId: userId || undefined });
  return { skipped: false };
}

async function sendPasswordResetEmail(to, token, userId = null) {
  const url = `${getAccountOrigin()}/reset-password?token=${encodeURIComponent(token)}`;
  const text = `Reset your SpotiQueue password\n\n${url}\n\nExpires in 1 hour.`;
  return sendMail({ to, subject: 'Reset your SpotiQueue password', text, userId });
}

/** When SMTP is off: store 6-digit code and log it (2 min TTL). */
async function issuePasswordResetLogCode(userId) {
  await query(
    `UPDATE password_reset_log_codes SET used_at = NOW()
     WHERE user_id = $1 AND used_at IS NULL AND expires_at > NOW()`,
    [userId]
  );
  const code = String(crypto.randomInt(0, 1000000)).padStart(6, '0');
  const codeHash = hashShortCode(`reset:${userId}`, code);
  const expiresAt = new Date(Date.now() + LOG_RESET_CODE_TTL_MS);
  await query(
    `INSERT INTO password_reset_log_codes (user_id, code_hash, expires_at) VALUES ($1, $2, $3)`,
    [userId, codeHash, expiresAt]
  );
  logger.always('password_reset_log_code', {
    userId,
    code,
    expiresAt: expiresAt.toISOString(),
    message: 'SMTP not configured; password reset code logged server-side only'
  });
  return { code, expiresAt, delivery: 'log' };
}

async function findPasswordResetLogCode(userId, code) {
  if (!code || !/^\d{6}$/.test(String(code).trim())) return null;
  const codeHash = hashShortCode(`reset:${userId}`, String(code).trim());
  return queryOne(
    `SELECT id FROM password_reset_log_codes
     WHERE user_id = $1 AND code_hash = $2 AND used_at IS NULL AND expires_at > NOW() LIMIT 1`,
    [userId, codeHash]
  );
}

async function consumePasswordResetLogCode(userId, code) {
  if (!code || !/^\d{6}$/.test(String(code).trim())) return null;
  const codeHash = hashShortCode(`reset:${userId}`, String(code).trim());
  return queryOne(
    `UPDATE password_reset_log_codes SET used_at = NOW()
     WHERE user_id = $1 AND code_hash = $2 AND used_at IS NULL AND expires_at > NOW()
     RETURNING *`,
    [userId, codeHash]
  );
}

module.exports = {
  PASSWORD_RESET_TTL_MS,
  PASSWORD_RESET_COOLDOWN_MS,
  LOG_RESET_CODE_TTL_MS,
  normalizeEmail,
  isValidEmailFormat,
  isSmtpConfigured,
  verifySmtpConnection,
  createEmailToken,
  consumeEmailToken,
  findEmailToken,
  sendMail,
  sendPasswordResetEmail,
  issuePasswordResetLogCode,
  findPasswordResetLogCode,
  consumePasswordResetLogCode
};