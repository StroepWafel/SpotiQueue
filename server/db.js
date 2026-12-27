const { runMigrations } = require('./db/migrate');
const { query } = require('./db/pool');
const { hashPassword, validatePasswordStrength } = require('./utils/password');
const logger = require('./utils/logger');

const DEFAULT_INSTANCE_CONFIG = [
  { key: 'cooldown_duration', value: '300' },
  { key: 'songs_before_cooldown', value: '1' },
  { key: 'fingerprinting_enabled', value: 'true' },
  { key: 'url_input_enabled', value: 'true' },
  { key: 'search_ui_enabled', value: 'true' },
  { key: 'queueing_enabled', value: 'true' },
  { key: 'rate_limit_redirect_to_admin', value: 'false' },
  { key: 'rate_limit_custom_message_enabled', value: 'false' },
  { key: 'rate_limit_custom_message', value: '' },
  { key: 'require_username', value: 'false' },
  { key: 'voting_enabled', value: 'false' },
  { key: 'voting_downvote_enabled', value: 'true' },
  { key: 'require_google_auth', value: 'off' },
  { key: 'require_github_auth', value: 'off' },
  { key: 'require_discord_auth', value: 'off' },
  { key: 'guest_whitelist_enabled', value: 'false' },
  { key: 'prequeue_enabled', value: 'false' },
  { key: 'aura_enabled', value: 'false' },
  { key: 'lyrics_delay_seconds', value: '0' },
  { key: 'queue_url', value: '' },
  { key: 'queue_undo_enabled', value: 'true' },
  { key: 'queue_undo_max_songs', value: '1' },
  { key: 'vote_bump_enabled', value: 'false' },
  { key: 'vote_bump_first_threshold', value: '3' },
  { key: 'vote_bump_growth', value: '3.33' },
  { key: 'vote_bump_max_steps', value: '3' },
  { key: 'ban_explicit', value: 'false' },
  { key: 'song_whitelist_enabled', value: 'false' },
  { key: 'song_blacklist_enabled', value: 'true' },
  { key: 'song_lists_visible', value: 'false' },
  { key: 'song_whitelist_visible', value: 'false' },
  { key: 'song_blacklist_visible', value: 'false' },
  { key: 'song_requests_enabled', value: 'false' },
  { key: 'guest_show_queue_length_estimate', value: 'false' },
  { key: 'guest_show_song_time_until', value: 'false' },
  { key: 'bigscreen_show_queue_length_estimate', value: 'false' },
  { key: 'bigscreen_show_song_time_until', value: 'false' }
];

async function seedDefaultInstanceConfig(instanceId) {
  for (const item of DEFAULT_INSTANCE_CONFIG) {
    await query(
      `INSERT INTO instance_config (instance_id, key, value)
       VALUES ($1, $2, $3)
       ON CONFLICT (instance_id, key) DO NOTHING`,
      [instanceId, item.key, item.value]
    );
  }
}

async function resetInstanceConfigToDefaults(instanceId) {
  await query('DELETE FROM instance_config WHERE instance_id = $1', [instanceId]);
  for (const item of DEFAULT_INSTANCE_CONFIG) {
    await query(
      `INSERT INTO instance_config (instance_id, key, value)
       VALUES ($1, $2, $3)`,
      [instanceId, item.key, item.value]
    );
  }
}

async function seedPlatformAdmin() {
  const email = process.env.PLATFORM_ADMIN_EMAIL;
  const password = process.env.PLATFORM_ADMIN_PASSWORD;
  if (!email || !password) return;

  const { bootstrapAllowed, createFirstAdmin } = require('./utils/userAdmin');
  const normalized = email.toLowerCase().trim();
  if (!(await bootstrapAllowed())) {
    logger.warn('platform_admin_seed_skipped', {
      email: normalized,
      reason: 'account_exists'
    });
    return;
  }
  const strength = validatePasswordStrength(password);
  if (!strength.ok) {
    logger.warn('platform_admin_seed_skipped', { email: normalized, reason: strength.error });
    return;
  }

  const passwordHash = await hashPassword(password);
  const user = await createFirstAdmin({ email: normalized, passwordHash });
  if (user) logger.info('platform_admin_seeded', { email: normalized });
}

/** Carry over Spotify app credentials from the environment variables older installs used. Runs once. */
async function importLegacySpotifyEnv() {
  const clientId = (process.env.SPOTIFY_CLIENT_ID || '').trim();
  const clientSecret = (process.env.SPOTIFY_CLIENT_SECRET || '').trim();
  if (!clientId || !clientSecret) return;
  const { getPlatformSetting, setPlatformSetting } = require('./utils/config');
  if (await getPlatformSetting('legacy_spotify_env_imported')) return;
  const { rows } = await query('SELECT id, spotify_client_id FROM users ORDER BY created_at LIMIT 1');
  if (!rows[0]) return;
  if (!rows[0].spotify_client_id) {
    const { encrypt } = require('./utils/encryption');
    await query('UPDATE users SET spotify_client_id = $1, spotify_client_secret_enc = $2 WHERE id = $3', [clientId, encrypt(clientSecret), rows[0].id]);
    logger.info('legacy_spotify_env_imported');
  }
  await setPlatformSetting('legacy_spotify_env_imported', 'true');
}

async function initDatabase() {
  if (!process.env.DATABASE_URL) {
    throw new Error('DATABASE_URL is required (SQLite is not supported in this OSS build)');
  }
  await runMigrations();
  await seedPlatformAdmin();
  await importLegacySpotifyEnv();
  await require('./utils/platformSettings').applyRuntimeHostSettings();
  logger.info('database_initialized');
}

function getDb() {
  return require('./db/pool');
}

module.exports = {
  initDatabase,
  importLegacySpotifyEnv,
  getDb,
  seedDefaultInstanceConfig,
  resetInstanceConfigToDefaults,
  DEFAULT_INSTANCE_CONFIG
};