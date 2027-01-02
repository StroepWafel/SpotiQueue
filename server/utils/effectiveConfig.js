const { getAllConfig, getConfig } = require('./config');

/** OSS has no plan gating, so the effective config is the stored config. */
async function getEffectiveInstanceConfig(instanceId) {
  return { config: await getAllConfig(instanceId) };
}

async function getEffectiveConfigValue(instanceId, key) {
  return getConfig(instanceId, key);
}

async function getEffectiveUndoMaxSongs(instanceId) {
  const n = parseInt((await getConfig(instanceId, 'queue_undo_max_songs')) || '1', 10);
  return Number.isFinite(n) && n >= 1 ? n : 1;
}

async function getEffectiveSongsBeforeCooldown(instanceId) {
  const n = parseInt((await getConfig(instanceId, 'songs_before_cooldown')) || '1', 10);
  return Number.isFinite(n) && n >= 1 ? n : 1;
}

async function isEffectiveVotingEnabled(instanceId) {
  return (await getConfig(instanceId, 'voting_enabled')) === 'true';
}

module.exports = {
  getEffectiveInstanceConfig,
  getEffectiveConfigValue,
  getEffectiveUndoMaxSongs,
  getEffectiveSongsBeforeCooldown,
  isEffectiveVotingEnabled
};
