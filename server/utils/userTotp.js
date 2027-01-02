const crypto = require('crypto');
const { query, queryOne } = require('../db/pool');
const { decrypt, encrypt } = require('./encryption');
const { verifyTotp, generateBackupCodes } = require('./totp');
const { hashPassword, verifyPassword } = require('./password');

function hashBackupCode(code) {
  const normalized = String(code).trim().toLowerCase().replace(/[^a-f0-9]/g, '');
  return crypto.createHash('sha256').update(normalized).digest('hex');
}

async function verifyUserTotpOrBackup(user, code) {
  if (!user?.totp_enabled_at || !user?.totp_secret_enc) return { ok: false };
  const secret = decrypt(user.totp_secret_enc);
  if (verifyTotp(secret, code)) return { ok: true, usedBackup: false };
  const hashes = user.totp_backup_codes_hash || [];
  const codeHash = hashBackupCode(code);
  const idx = hashes.indexOf(codeHash);
  if (idx === -1) return { ok: false };
  const next = hashes.filter((_, i) => i !== idx);
  await query('UPDATE users SET totp_backup_codes_hash = $2, updated_at = NOW() WHERE id = $1', [user.id, next]);
  return { ok: true, usedBackup: true };
}

async function enableUserTotp(userId, secret, backupCodes) {
  const hashes = backupCodes.map(hashBackupCode);
  await query(
    `UPDATE users SET totp_secret_enc = $2, totp_enabled_at = NOW(), totp_backup_codes_hash = $3, updated_at = NOW() WHERE id = $1`,
    [userId, encrypt(secret), hashes]
  );
}

async function disableUserTotp(userId) {
  await query(
    `UPDATE users SET totp_secret_enc = NULL, totp_enabled_at = NULL, totp_backup_codes_hash = NULL, updated_at = NOW() WHERE id = $1`,
    [userId]
  );
}

async function loadUserForTotp(userId) {
  return queryOne(
    `SELECT id, email, password_hash, role, banned_at, email_verified_at, totp_secret_enc, totp_enabled_at, totp_backup_codes_hash
     FROM users WHERE id = $1`,
    [userId]
  );
}

module.exports = {
  hashBackupCode,
  verifyUserTotpOrBackup,
  enableUserTotp,
  disableUserTotp,
  loadUserForTotp,
  generateBackupCodes,
  verifyPassword,
  hashPassword
};