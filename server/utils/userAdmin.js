const { query, queryOne } = require('../db/pool');
const { clearTokenCache } = require('./spotify');
const { destroyUserSessions } = require('./sessionCookies');

async function deleteInstanceById(instanceId) {
  clearTokenCache(instanceId);
  await query('DELETE FROM instances WHERE id = $1', [instanceId]);
}

async function bootstrapAllowed() {
  const row = await queryOne('SELECT COUNT(*)::int AS n FROM users');
  return (row?.n || 0) === 0;
}

module.exports = { deleteInstanceById, destroyUserSessions, bootstrapAllowed };