const {
  generateRegistrationOptions,
  verifyRegistrationResponse,
  generateAuthenticationOptions,
  verifyAuthenticationResponse
} = require('@simplewebauthn/server');
const { query, queryOne } = require('../db/pool');
const { getPublicOrigin } = require('./domains');
const { isHardenedRuntime } = require('./runtime');

function getWebAuthnConfig() {
  const hardened = isHardenedRuntime();
  if (hardened || process.env.PUBLIC_ORIGIN) {
    let origin = getPublicOrigin();
    let rpID = 'localhost';
    try {
      const url = new URL(origin);
      rpID = url.hostname;
      origin = url.origin;
    } catch {
      /* keep the localhost default */
    }
    return { rpID, rpName: 'SpotiQueue', origins: [origin] };
  }
  const port = process.env.PORT || 5000;
  const local = `http://localhost:${port}`;
  return { rpID: 'localhost', rpName: 'SpotiQueue', origins: [local, `http://127.0.0.1:${port}`] };
}

function userIdToBytes(userId) {
  const hex = String(userId).replace(/-/g, '');
  const out = new Uint8Array(16);
  for (let i = 0; i < 16 && i * 2 + 1 < hex.length; i++) {
    out[i] = parseInt(hex.slice(i * 2, i * 2 + 2), 16);
  }
  return out;
}

async function listCredentialsForUser(userId) {
  const result = await query(
    `SELECT id, name, created_at, last_used_at, transports FROM user_webauthn_credentials WHERE user_id = $1 ORDER BY created_at ASC`,
    [userId]
  );
  return result.rows.map((row) => ({
    id: row.id,
    name: row.name,
    createdAt: row.created_at,
    lastUsedAt: row.last_used_at,
    transports: row.transports || []
  }));
}

async function userHasWebAuthnCredentials(userId) {
  const row = await queryOne('SELECT 1 AS ok FROM user_webauthn_credentials WHERE user_id = $1 LIMIT 1', [userId]);
  return !!row;
}

async function getCredentialRowsForUser(userId) {
  return (await query(
    'SELECT id, credential_id, public_key, counter, transports FROM user_webauthn_credentials WHERE user_id = $1',
    [userId]
  )).rows;
}

async function createRegistrationOptions(user) {
  const { rpID, rpName } = getWebAuthnConfig();
  const existing = await getCredentialRowsForUser(user.id);
  return generateRegistrationOptions({
    rpName,
    rpID,
    userName: user.email,
    userDisplayName: user.email,
    userID: userIdToBytes(user.id),
    attestationType: 'none',
    excludeCredentials: existing.map((row) => ({ id: row.credential_id, transports: row.transports || undefined })),
    authenticatorSelection: { residentKey: 'preferred', userVerification: 'required' }
  });
}

async function verifyAndStoreRegistration(user, response, expectedChallenge, name) {
  const { rpID, origins } = getWebAuthnConfig();
  const verification = await verifyRegistrationResponse({
    response,
    expectedChallenge,
    expectedOrigin: origins,
    expectedRPID: rpID,
    requireUserVerification: true
  });
  if (!verification.verified || !verification.registrationInfo) {
    const err = new Error('Could not verify security key');
    err.status = 400;
    throw err;
  }
  const { credential, credentialDeviceType, credentialBackedUp } = verification.registrationInfo;
  const label = String(name || '').trim().slice(0, 64) || 'Security key';
  const row = await queryOne(
    `INSERT INTO user_webauthn_credentials (user_id, credential_id, public_key, counter, transports, name)
     VALUES ($1, $2, $3, $4, $5, $6) RETURNING id, name, created_at, last_used_at`,
    [user.id, credential.id, Buffer.from(credential.publicKey), credential.counter || 0, response?.response?.transports || credential.transports || null, label]
  );
  return {
    id: row.id,
    name: row.name,
    createdAt: row.created_at,
    lastUsedAt: row.last_used_at,
    deviceType: credentialDeviceType,
    backedUp: credentialBackedUp
  };
}

async function createAuthenticationOptions(userId) {
  const { rpID } = getWebAuthnConfig();
  const existing = await getCredentialRowsForUser(userId);
  if (!existing.length) {
    const err = new Error('No security keys registered');
    err.status = 400;
    throw err;
  }
  return generateAuthenticationOptions({
    rpID,
    allowCredentials: existing.map((row) => ({ id: row.credential_id, transports: row.transports || undefined })),
    userVerification: 'required'
  });
}

async function verifyAuthentication(userId, response, expectedChallenge) {
  const { rpID, origins } = getWebAuthnConfig();
  const row = typeof response?.id === 'string' && await queryOne(
    'SELECT id, user_id, credential_id, public_key, counter, transports FROM user_webauthn_credentials WHERE credential_id = $1',
    [response?.id]
  );
  if (!row || row.user_id !== userId) {
    const err = new Error('Unknown security key');
    err.status = 401;
    throw err;
  }
  const verification = await verifyAuthenticationResponse({
    response,
    expectedChallenge,
    expectedOrigin: origins,
    expectedRPID: rpID,
    credential: {
      id: row.credential_id,
      publicKey: new Uint8Array(row.public_key),
      counter: Number(row.counter) || 0,
      transports: row.transports || undefined
    },
    requireUserVerification: true
  });
  if (!verification.verified) {
    const err = new Error('Security key verification failed');
    err.status = 401;
    throw err;
  }
  const newCounter = verification.authenticationInfo.newCounter;
  const storedCounter = Number(row.counter) || 0;
  await query(
    'UPDATE user_webauthn_credentials SET counter = $2, last_used_at = NOW() WHERE id = $1',
    [row.id, Math.max(storedCounter, Number(newCounter) || 0)]
  );
  return { ok: true };
}

async function deleteCredential(userId, credentialRowId) {
  const result = await query(
    'DELETE FROM user_webauthn_credentials WHERE id = $1 AND user_id = $2 RETURNING id',
    [credentialRowId, userId]
  );
  return result.rowCount > 0;
}

module.exports = {
  listCredentialsForUser,
  userHasWebAuthnCredentials,
  createRegistrationOptions,
  verifyAndStoreRegistration,
  createAuthenticationOptions,
  verifyAuthentication,
  deleteCredential
};