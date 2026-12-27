const bcrypt = require('bcrypt');

const SALT_ROUNDS = 12;
const MIN_PASSWORD_LENGTH = 8;

const DUMMY_HASH = '$2b$12$/QHDzecxkce4hKaSejMI6ubFVCm3Fped7s/wvuj4VccZG4SIuYks2';

function validatePasswordStrength(password) {
  if (typeof password !== 'string' || password.length < MIN_PASSWORD_LENGTH) {
    return { ok: false, error: `Password must be at least ${MIN_PASSWORD_LENGTH} characters` };
  }
  return { ok: true };
}

async function hashPassword(password) {
  return bcrypt.hash(password, SALT_ROUNDS);
}

async function verifyPassword(password, hash) {
  if (!hash || typeof password !== 'string') return false;
  return bcrypt.compare(password, hash);
}

module.exports = {
  hashPassword,
  verifyPassword,
  validatePasswordStrength,
  DUMMY_HASH,
  MIN_PASSWORD_LENGTH
};