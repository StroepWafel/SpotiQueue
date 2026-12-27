const { runMigrations } = require('./db/migrate');
const { queryOne, query } = require('./db/pool');
const { hashPassword } = require('./utils/password');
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
  { key: 'guest_whitelist_require_platform_account', value: 'false' },
  { key: 'prequeue_enabled', value: 'false' },
  { key: 'aura_enabled', value: 'false' },
  { key: 'lyrics_delay_seconds', value: '0' },
  { key: 'queue_url', value: '' },
  { key: 'queue_grace_period_enabled', value: 'true' },
  { key: 'queue_grace_period_seconds', value: '5' },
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
  { key: 'bigscreen_show_song_time_until', value: 'false' },
  { key: 'guest_local_auth_enabled', value: 'false' },
  { key: 'queue_theme_preset', value: 'default' },
  { key: 'donation_url', value: '' },
  { key: 'donation_banner_enabled', value: 'false' },
  { key: 'donation_footer_enabled', value: 'false' }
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

  const normalized = email.toLowerCase().trim();
  const existing = await queryOne('SELECT id, role FROM users WHERE email = $1', [normalized]);
  if (existing) {
    logger.warn('platform_admin_seed_skipped', {
      email: normalized,
      reason: 'email_exists'
    });
    return;
  }

  const passwordHash = await hashPassword(password);
  await query(
    `INSERT INTO users (email, password_hash, role, email_verified_at)
     VALUES ($1, $2, 'platform_admin', NOW())`,
    [normalized, passwordHash]
  );
  logger.info('platform_admin_seeded', { email: normalized });
}

async function initDatabase() {
  if (!process.env.DATABASE_URL) {
    throw new Error('DATABASE_URL is required (SQLite is not supported in this OSS build)');
  }
  await runMigrations();
  await seedPlatformAdmin();
  logger.info('database_initialized');
}

function getDb() {
  return require('./db/pool');
}

module.exports = {
  initDatabase,
  getDb,
  seedDefaultInstanceConfig,
  resetInstanceConfigToDefaults,
  DEFAULT_INSTANCE_CONFIG
};