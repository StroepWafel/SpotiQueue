const crypto = require('crypto');

const ALGORITHM = 'aes-256-gcm';
const IV_LENGTH = 12;
const TAG_LENGTH = 16;

function getKey() {
  const raw = process.env.ENCRYPTION_KEY;
  if (!raw) {
    throw new Error('ENCRYPTION_KEY is not configured');
  }
  return crypto.createHash('sha256').update(raw).digest();
}

function encrypt(plaintext) {
  if (plaintext == null || plaintext === '') return null;
  const key = getKey();
  const iv = crypto.randomBytes(IV_LENGTH);
  const cipher = crypto.createCipheriv(ALGORITHM, key, iv);
  const encrypted = Buffer.concat([cipher.update(String(plaintext), 'utf8'), cipher.final()]);
  const tag = cipher.getAuthTag();
  return Buffer.concat([iv, tag, encrypted]).toString('base64');
}

function decrypt(ciphertext) {
  if (ciphertext == null || ciphertext === '') return null;
  const key = getKey();
  const data = Buffer.from(ciphertext, 'base64');
  const iv = data.subarray(0, IV_LENGTH);
  const tag = data.subarray(IV_LENGTH, IV_LENGTH + TAG_LENGTH);
  const encrypted = data.subarray(IV_LENGTH + TAG_LENGTH);
  const decipher = crypto.createDecipheriv(ALGORITHM, key, iv);
  decipher.setAuthTag(tag);
  const decrypted = Buffer.concat([decipher.update(encrypted), decipher.final()]);
  return decrypted.toString('utf8');
}

/** Unsalted SHA-256. Only for full-entropy tokens of about 32 bytes or more. */
function hashToken(token) {
  return crypto.createHash('sha256').update(token).digest('hex');
}

const fallbackPepper = crypto.randomBytes(32);

/** Keyed HMAC for low-entropy values such as short numeric codes. */
function hashShortCode(scope, code) {
  const pepper = process.env.ENCRYPTION_KEY ? getKey() : fallbackPepper;
  return crypto.createHmac('sha256', pepper).update(`${scope}:${code}`).digest('hex');
}

module.exports = { encrypt, decrypt, hashToken, hashShortCode };