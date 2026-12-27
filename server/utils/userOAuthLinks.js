const { query, queryOne } = require('../db/pool');

async function linkGoogleToUser(userId, { googleId, googleUsername, googleAvatar }) {
  const conflict = await queryOne('SELECT id FROM users WHERE google_id = $1 AND id <> $2', [googleId, userId]);
  if (conflict) return { ok: false, reason: 'conflict' };
  await query(
    `UPDATE users SET google_id = $2, google_username = $3, google_avatar = $4, google_linked_at = NOW(), email_verified_at = COALESCE(email_verified_at, NOW()), updated_at = NOW() WHERE id = $1`,
    [userId, googleId, googleUsername, googleAvatar]
  );
  return { ok: true };
}

async function linkGithubToUser(userId, { githubId, githubUsername, githubAvatar }) {
  const conflict = await queryOne('SELECT id FROM users WHERE github_id = $1 AND id <> $2', [githubId, userId]);
  if (conflict) return { ok: false, reason: 'conflict' };
  await query(
    `UPDATE users SET github_id = $2, github_username = $3, github_avatar = $4, github_linked_at = NOW(), email_verified_at = COALESCE(email_verified_at, NOW()), updated_at = NOW() WHERE id = $1`,
    [userId, githubId, githubUsername, githubAvatar]
  );
  return { ok: true };
}

module.exports = { linkGoogleToUser, linkGithubToUser };