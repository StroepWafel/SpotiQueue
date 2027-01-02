#!/usr/bin/env node
/**
 * Apply pending SQL migrations without starting the HTTP server.
 * Used during deploy cutover while maintenance mode blocks new API traffic.
 */
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');

require('dotenv').config({ path: path.join(ROOT, '.env') });

const { runMigrations } = require(path.join(ROOT, 'server/db/migrate.js'));
const logger = require(path.join(ROOT, 'server/utils/logger.js'));

runMigrations()
  .then(() => {
    logger.info('migrations_complete');
    process.exit(0);
  })
  .catch((err) => {
    logger.error('migrations_failed', logger.errorFields(err));
    process.exit(1);
  });
