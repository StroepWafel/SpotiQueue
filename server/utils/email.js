const nodemailer = require('nodemailer');
const crypto = require('crypto');
const { queryOne, query } = require('../db/pool');
const { hashToken, hashShortCode } = require('./encryption');
const { getAccountOrigin, getPublicOrigin } = require('./domains');
const { getSmtpConfig } = require('./platformSettings');
const logger = require('./logger');

const TOKEN_TTL_MS = 24 * 60 * 60 * 1000;
const PASSWORD_RESET_TTL_MS = 60 * 60 * 1000;
const PASSWORD_RESET_COOLDOWN_MS = 2 * 60 * 1000;
const LOG_RESET_CODE_TTL_MS = 2 * 60 * 1000;
const LOG_RESET_CODE_MAX_ATTEMPTS = 5;
const LOG_RESET_CODE_HOURLY_LIMIT = 10;
/** Max successful SMTP sends per recipient email in a rolling 24h window. */
const EMAIL_DAILY_LIMIT = 10;

const EMAIL_RE = /^[a-z0-9.!#$%&'*+/=?^_`{|}~-]+@[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?(?:\.[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?)+$/i;

const BRAND = '#1DB954';
const BRAND_DARK = '#169c46';
const INK = '#0a0f0d';
const MUTED = '#5c6b64';
const BORDER = '#e2e8e5';
const CARD_BG = '#ffffff';
const PAGE_BG = '#f4f7f5';

function escapeHtml(value) {
  return String(value ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

/**
 * Shared SpotiQueue transactional email shell (inline styles for clients).
 * @param {{ title: string, bodyHtml: string, cta?: { href: string, label: string }, footnote?: string }} opts
 */
function renderEmailHtml({ title, bodyHtml, cta, footnote }) {
  const homeUrl = getPublicOrigin();
  const homeDisplay = String(homeUrl).replace(/^https?:\/\//i, '');
  const safeTitle = escapeHtml(title);
  const ctaBlock = cta
    ? `
              <table role="presentation" cellpadding="0" cellspacing="0" border="0" style="margin:8px 0 24px;">
                <tr>
                  <td>
                    <a href="${escapeHtml(cta.href)}"
                       style="display:inline-block;background:${BRAND};color:#ffffff;text-decoration:none;font-family:Arial,Helvetica,sans-serif;font-size:15px;font-weight:600;line-height:1;padding:14px 22px;border-radius:8px;">
                      ${escapeHtml(cta.label)}
                    </a>
                  </td>
                </tr>
              </table>`
    : '';
  const footnoteBlock = footnote
    ? `<p style="margin:0;font-family:Arial,Helvetica,sans-serif;font-size:13px;line-height:1.5;color:${MUTED};">${footnote}</p>`
    : '';

  return `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1" />
  <title>${safeTitle}</title>
</head>
<body style="margin:0;padding:0;background:${PAGE_BG};">
  <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="background:${PAGE_BG};">
    <tr>
      <td align="center" style="padding:32px 16px;">
        <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="max-width:560px;background:${CARD_BG};border:1px solid ${BORDER};border-radius:12px;overflow:hidden;">
          <tr>
            <td style="background:${INK};padding:20px 28px;">
              <p style="margin:0;font-family:Arial,Helvetica,sans-serif;font-size:18px;font-weight:700;letter-spacing:-0.02em;color:${BRAND};">
                SpotiQueue
              </p>
            </td>
          </tr>
          <tr>
            <td style="padding:28px;">
              <h1 style="margin:0 0 16px;font-family:Arial,Helvetica,sans-serif;font-size:22px;line-height:1.3;font-weight:700;color:${INK};">
                ${safeTitle}
              </h1>
              <div style="font-family:Arial,Helvetica,sans-serif;font-size:15px;line-height:1.55;color:#24332c;">
                ${bodyHtml}
              </div>
              ${ctaBlock}
              ${footnoteBlock}
            </td>
          </tr>
          <tr>
            <td style="padding:16px 28px 22px;border-top:1px solid ${BORDER};">
              <p style="margin:0;font-family:Arial,Helvetica,sans-serif;font-size:12px;line-height:1.45;color:${MUTED};">
                SpotiQueue · <a href="${escapeHtml(homeUrl)}" style="color:${BRAND_DARK};text-decoration:none;">${escapeHtml(homeDisplay)}</a>
              </p>
            </td>
          </tr>
        </table>
      </td>
    </tr>
  </table>
</body>
</html>`;
}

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

async function invalidateEmailTokens(userId, purpose) {
  await query('UPDATE email_tokens SET used_at = NOW() WHERE user_id = $1 AND purpose = $2 AND used_at IS NULL', [userId, purpose]);
}

/** Forget a token whose email was never sent, so the next request can try again. */
async function discardEmailToken(rawToken) {
  await query('DELETE FROM email_tokens WHERE token_hash = $1', [hashToken(rawToken)]);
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
  await invalidateEmailTokens(userId, purpose);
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

async function assertEmailBudget(to, userId = null) {
  const email = normalizeEmail(to);
  if (!email) return;

  const recipientRow = await queryOne(
    `SELECT COUNT(*)::int AS n FROM email_sends
     WHERE recipient_email = $1 AND created_at > NOW() - INTERVAL '24 hours'`,
    [email]
  );
  if ((recipientRow?.n || 0) >= EMAIL_DAILY_LIMIT) {
    const err = new Error(
      `Email send limit reached (${EMAIL_DAILY_LIMIT} per day for this address). Try again later.`
    );
    err.code = 'email_daily_limit';
    err.status = 429;
    throw err;
  }

  if (userId) {
    const userRow = await queryOne(
      `SELECT COUNT(*)::int AS n FROM email_sends
       WHERE user_id = $1 AND created_at > NOW() - INTERVAL '24 hours'`,
      [userId]
    );
    if ((userRow?.n || 0) >= EMAIL_DAILY_LIMIT) {
      const err = new Error(
        `Email send limit reached (${EMAIL_DAILY_LIMIT} per day for this account). Try again later.`
      );
      err.code = 'email_daily_limit';
      err.status = 429;
      throw err;
    }
  }
}

async function recordEmailSend(to, subject, userId = null) {
  const email = normalizeEmail(to);
  if (!email) return;
  try {
    await query(
      `INSERT INTO email_sends (recipient_email, user_id, subject) VALUES ($1, $2, $3)`,
      [email, userId || null, subject || null]
    );
    await query(`DELETE FROM email_sends WHERE created_at < NOW() - INTERVAL '7 days'`);
  } catch (err) {
    logger.warn('email_send_record_failed', { to: email, ...logger.errorFields(err) });
  }
}

async function sendMail({ to, subject, text, html, userId = null }) {
  const transport = await getTransporter();
  const smtp = await getSmtpConfig();
  const from = smtp.from || smtp.user || 'noreply@localhost';
  if (!transport) {
    logger.warn('email_skipped_no_smtp', { to, subject });
    return { skipped: true };
  }
  await assertEmailBudget(to, userId);
  await transport.sendMail({ from, to, subject, text, html });
  await recordEmailSend(to, subject, userId);
  logger.info('email_sent', { to, subject, userId: userId || undefined });
  return { skipped: false };
}

async function sendPasswordResetEmail(to, token, userId = null) {
  const url = `${getAccountOrigin()}/reset-password?token=${encodeURIComponent(token)}`;
  const text =
    `Reset your SpotiQueue password\n\n` +
    `Open this link to choose a new password:\n${url}\n\n` +
    `This link expires in 1 hour. If you did not request a reset, ignore this message.`;
  const html = renderEmailHtml({
    title: 'Reset your password',
    bodyHtml:
      `<p style="margin:0 0 12px;">Choose a new password for your SpotiQueue account.</p>` +
      `<p style="margin:0 0 20px;font-size:13px;color:${MUTED};word-break:break-all;">` +
      `<a href="${escapeHtml(url)}" style="color:${BRAND_DARK};">${escapeHtml(url)}</a></p>`,
    cta: { href: url, label: 'Reset password' },
    footnote: 'This link expires in 1 hour. If you did not request a reset, you can ignore this message.'
  });
  return sendMail({ to, subject: 'Reset your SpotiQueue password', text, html, userId });
}

/** End every outstanding reset link and code for the user. */
async function invalidatePasswordResets(userId) {
  await invalidateEmailTokens(userId, 'password_reset');
  await query('UPDATE password_reset_log_codes SET used_at = NOW() WHERE user_id = $1 AND used_at IS NULL', [userId]);
}

/** When SMTP is off: store 6-digit code and log it (2 min TTL). */
async function issuePasswordResetLogCode(userId) {
  await query(`DELETE FROM password_reset_log_codes WHERE created_at < NOW() - INTERVAL '1 day'`);
  const recent = await queryOne(
    `SELECT COUNT(*)::int AS n FROM password_reset_log_codes WHERE user_id = $1 AND created_at > NOW() - INTERVAL '1 hour'`,
    [userId]
  );
  if ((recent?.n || 0) >= LOG_RESET_CODE_HOURLY_LIMIT) {
    logger.warn('password_reset_log_code_limited', { userId });
    return { code: null, delivery: 'log' };
  }
  await invalidatePasswordResets(userId);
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

/** Count a failed guess against the active code and end it after too many. */
async function recordPasswordResetLogCodeFailure(userId) {
  await query(
    `UPDATE password_reset_log_codes
     SET attempts = attempts + 1, used_at = CASE WHEN attempts + 1 >= $2 THEN NOW() ELSE used_at END
     WHERE user_id = $1 AND used_at IS NULL AND expires_at > NOW()`,
    [userId, LOG_RESET_CODE_MAX_ATTEMPTS]
  );
}

async function findPasswordResetLogCode(userId, code) {
  const value = String(code || '').trim();
  // Take the attempt before comparing so parallel guesses cannot exceed the limit.
  const row = await queryOne(
    `UPDATE password_reset_log_codes SET attempts = attempts + 1
     WHERE user_id = $1 AND used_at IS NULL AND expires_at > NOW() AND attempts < $2
     RETURNING id, code_hash, attempts`,
    [userId, LOG_RESET_CODE_MAX_ATTEMPTS]
  );
  if (!row) return null;
  if (/^\d{6}$/.test(value) && row.code_hash === hashShortCode(`reset:${userId}`, value)) {
    await query('UPDATE password_reset_log_codes SET attempts = GREATEST(attempts - 1, 0) WHERE id = $1', [row.id]);
    return { id: row.id };
  }
  if (row.attempts >= LOG_RESET_CODE_MAX_ATTEMPTS) {
    await query('UPDATE password_reset_log_codes SET used_at = NOW() WHERE id = $1', [row.id]);
  }
  return null;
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
  LOG_RESET_CODE_MAX_ATTEMPTS,
  LOG_RESET_CODE_HOURLY_LIMIT,
  EMAIL_DAILY_LIMIT,
  invalidateEmailTokens,
  invalidatePasswordResets,
  recordPasswordResetLogCodeFailure,
  normalizeEmail,
  isValidEmailFormat,
  isSmtpConfigured,
  verifySmtpConnection,
  createEmailToken,
  discardEmailToken,
  consumeEmailToken,
  findEmailToken,
  sendMail,
  sendPasswordResetEmail,
  issuePasswordResetLogCode,
  findPasswordResetLogCode,
  consumePasswordResetLogCode
};