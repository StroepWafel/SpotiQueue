const crypto = require('crypto');

function decodeBase32(secret) {
  const alphabet = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567';
  let bits = '';
  const cleaned = String(secret).replace(/=+$/, '').toUpperCase().replace(/\s/g, '');
  for (let i = 0; i < cleaned.length; i++) {
    const idx = alphabet.indexOf(cleaned[i]);
    if (idx === -1) throw new Error('Invalid base32');
    bits += idx.toString(2).padStart(5, '0');
  }
  const bytes = [];
  for (let i = 0; i + 8 <= bits.length; i += 8) {
    bytes.push(parseInt(bits.slice(i, i + 8), 2));
  }
  return Buffer.from(bytes);
}

function encodeBase32(buffer) {
  const alphabet = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567';
  let bits = '';
  for (const byte of buffer) bits += byte.toString(2).padStart(8, '0');
  let out = '';
  for (let i = 0; i < bits.length; i += 5) {
    const chunk = bits.slice(i, i + 5);
    if (chunk.length < 5) break;
    out += alphabet[parseInt(chunk, 2)];
  }
  return out;
}

function hotpCode(key, counter) {
  const buf = Buffer.alloc(8);
  buf.writeBigUInt64BE(BigInt(counter));
  const hmac = crypto.createHmac('sha1', key).update(buf).digest();
  const offset = hmac[hmac.length - 1] & 0xf;
  const bin =
    ((hmac[offset] & 0x7f) << 24) |
    ((hmac[offset + 1] & 0xff) << 16) |
    ((hmac[offset + 2] & 0xff) << 8) |
    (hmac[offset + 3] & 0xff);
  return String(bin % 1000000).padStart(6, '0');
}

function generateTotpSecret(bytes = 20) {
  return encodeBase32(crypto.randomBytes(bytes));
}

function verifyTotp(secretStr, token) {
  if (!token || !secretStr) return false;
  const digits = String(token).replace(/\D/g, '');
  const clean = digits.length === 6 ? digits : String(token).replace(/\s/g, '');
  if (!/^\d{6}$/.test(clean)) return false;
  let key;
  try {
    key = decodeBase32(secretStr);
  } catch {
    return false;
  }
  const step = 30;
  const counter = Math.floor(Math.floor(Date.now() / 1000) / step);
  for (const delta of [-2, -1, 0, 1, 2]) {
    const c = counter + delta;
    if (c < 0) continue;
    if (hotpCode(key, c) === clean) return true;
  }
  return false;
}

function otpauthUrl(email, secret, issuer = 'SpotiQueue') {
  const label = encodeURIComponent(`${issuer}:${email}`);
  const params = new URLSearchParams({ secret, issuer, algorithm: 'SHA1', digits: '6', period: '30' });
  return `otpauth://totp/${label}?${params.toString()}`;
}

function generateBackupCodes(count = 8) {
  const codes = [];
  for (let i = 0; i < count; i++) codes.push(crypto.randomBytes(10).toString('hex'));
  return codes;
}

module.exports = { generateTotpSecret, verifyTotp, otpauthUrl, generateBackupCodes };