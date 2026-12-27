const { query, queryOne } = require('../db/pool');

async function getConfig(instanceId, key) {
  const row = await queryOne(
    'SELECT value FROM instance_config WHERE instance_id = $1 AND key = $2',
    [instanceId, key]
  );
  return row ? row.value : null;
}

async function setConfig(instanceId, key, value) {
  await query(
    `INSERT INTO instance_config (instance_id, key, value, updated_at)
     VALUES ($1, $2, $3, NOW())
     ON CONFLICT (instance_id, key) DO UPDATE SET value = $3, updated_at = NOW()`,
    [instanceId, key, value]
  );
  return true;
}

async function getAllConfig(instanceId) {
  const result = await query('SELECT key, value FROM instance_config WHERE instance_id = $1', [instanceId]);
  const config = {};
  result.rows.forEach((row) => { config[row.key] = row.value; });
  return config;
}

async function getPlatformSetting(key) {
  const row = await queryOne('SELECT value FROM platform_settings WHERE key = $1', [key]);
  return row ? row.value : null;
}

async function setPlatformSetting(key, value) {
  await query(
    `INSERT INTO platform_settings (key, value, updated_at) VALUES ($1, $2, NOW())
     ON CONFLICT (key) DO UPDATE SET value = $2, updated_at = NOW()`,
    [key, value]
  );
}

async function getUserSetting(userId, key) {
  const row = await queryOne(
    'SELECT value FROM user_settings WHERE user_id = $1 AND key = $2',
    [userId, key]
  );
  return row ? row.value : null;
}

async function setUserSetting(userId, key, value) {
  await query(
    `INSERT INTO user_settings (user_id, key, value, updated_at) VALUES ($1, $2, $3, NOW())
     ON CONFLICT (user_id, key) DO UPDATE SET value = $3, updated_at = NOW()`,
    [userId, key, value]
  );
}

async function deleteConfig(instanceId, key) {
  await query('DELETE FROM instance_config WHERE instance_id = $1 AND key = $2', [instanceId, key]);
}

module.exports = {
  getConfig,
  setConfig,
  getAllConfig,
  deleteConfig,
  getPlatformSetting,
  setPlatformSetting,
  getUserSetting,
  setUserSetting
};