const fs = require('fs');
const path = require('path');
const { query, queryOne } = require('./pool');
const logger = require('../utils/logger');

async function ensureMigrationsTable() {
  await query(`
    CREATE TABLE IF NOT EXISTS schema_migrations (
      id SERIAL PRIMARY KEY,
      name TEXT UNIQUE NOT NULL,
      applied_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    )
  `);
}

async function runMigrations() {
  await ensureMigrationsTable();
  const migrationsDir = path.join(__dirname, 'migrations');
  const files = fs.readdirSync(migrationsDir)
    .filter((f) => f.endsWith('.sql'))
    .sort();

  for (const file of files) {
    const applied = await queryOne(
      'SELECT 1 FROM schema_migrations WHERE name = $1',
      [file]
    );
    if (applied) continue;

    const sql = fs.readFileSync(path.join(migrationsDir, file), 'utf8');
    await query('BEGIN');
    try {
      await query(sql);
      await query('INSERT INTO schema_migrations (name) VALUES ($1)', [file]);
      await query('COMMIT');
      logger.info('migration_applied', { file });
    } catch (err) {
      await query('ROLLBACK');
      throw err;
    }
  }
}

module.exports = { runMigrations };