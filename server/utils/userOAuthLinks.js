const { query, queryOne } = require('../db/pool');

const PROVIDERS = ['google', 'github'];

function column(provider) {
  if (!PROVIDERS.includes(provider)) throw new Error(`Unknown account provider: ${provider}`);
  return provider;
}

/** Normalize a provider profile into the fields stored on the user. */
function accountProfile(provider, profile) {
  const id = String(profile.id || '');
  if (provider === 'google') {
    return { id, username: profile.email || profile.name || `google-${id}`, avatar: profile.picture || null };
  }
  return { id, username: profile.login || `github-${id}`, avatar: profile.avatar_url || null };
}

/** Attach a provider to the user. Never takes another user's link or replaces an existing one. */
async function linkProviderToUser(userId, provider, { id, username, avatar }) {
  const p = column(provider);
  if (!userId || !id) return { ok: false, reason: 'missing' };
  const taken = await queryOne(`SELECT id FROM users WHERE ${p}_id = $1 AND id <> $2`, [String(id), userId]);
  if (taken) return { ok: false, reason: 'conflict' };
  try {
    const updated = await queryOne(
      `UPDATE users SET ${p}_id = $2, ${p}_username = $3, ${p}_avatar = $4, ${p}_linked_at = NOW(), updated_at = NOW()
       WHERE id = $1 AND ${p}_id IS NULL RETURNING id`,
      [userId, String(id), username || null, avatar || null]
    );
    return updated ? { ok: true } : { ok: false, reason: 'already_linked' };
  } catch (err) {
    if (err.code === '23505') return { ok: false, reason: 'conflict' };
    throw err;
  }
}

async function refreshProviderProfile(userId, provider, { username, avatar }) {
  const p = column(provider);
  await query(
    `UPDATE users SET ${p}_username = COALESCE($2, ${p}_username), ${p}_avatar = COALESCE($3, ${p}_avatar), updated_at = NOW()
     WHERE id = $1`,
    [userId, username || null, avatar || null]
  );
}

async function unlinkProvider(userId, provider) {
  const p = column(provider);
  await query(
    `UPDATE users SET ${p}_id = NULL, ${p}_username = NULL, ${p}_avatar = NULL, ${p}_linked_at = NULL, updated_at = NOW()
     WHERE id = $1`,
    [userId]
  );
}

module.exports = { PROVIDERS, accountProfile, linkProviderToUser, refreshProviderProfile, unlinkProvider };
