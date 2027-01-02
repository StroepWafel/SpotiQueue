const { getPool, query, queryOne } = require('../db/pool');
const { clearTokenCache } = require('./spotify');
const { destroyUserSessions } = require('./sessionCookies');

const ADMIN_BOOTSTRAP_LOCK = 724193011;

async function deleteInstanceById(instanceId) {
  clearTokenCache(instanceId);
  await query('DELETE FROM instances WHERE id = $1', [instanceId]);
}

/** Account creation is open only while the install has no users. */
async function bootstrapAllowed() {
  const row = await queryOne('SELECT 1 AS ok FROM users LIMIT 1');
  return !row;
}

/**
 * Create the single admin account. Returns null when any user already exists.
 * The advisory lock serializes concurrent first-run requests.
 */
async function createFirstAdmin({ email, passwordHash }, pool = getPool()) {
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    await client.query('SELECT pg_advisory_xact_lock($1)', [ADMIN_BOOTSTRAP_LOCK]);
    const existing = await client.query('SELECT 1 FROM users LIMIT 1');
    if (existing.rows.length) {
      await client.query('ROLLBACK');
      return null;
    }
    const inserted = await client.query(
      `INSERT INTO users (email, password_hash, email_verified_at, role) VALUES ($1, $2, NOW(), 'platform_admin') RETURNING *`,
      [email, passwordHash]
    );
    await client.query('COMMIT');
    return inserted.rows[0];
  } catch (err) {
    await client.query('ROLLBACK').catch(() => {});
    throw err;
  } finally {
    client.release();
  }
}

module.exports = { deleteInstanceById, destroyUserSessions, bootstrapAllowed, createFirstAdmin };
