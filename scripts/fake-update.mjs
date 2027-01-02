#!/usr/bin/env node
/**
 * Turn the hidden test update on or off.
 *   npm run fake-update:on
 *   npm run fake-update:off
 * The Updates page hides this unless one of these commands has turned it on.
 */
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
require('dotenv').config({ path: path.join(ROOT, '.env') });

const mode = String(process.argv[2] || '').trim().toLowerCase();
if (mode !== 'on' && mode !== 'off') {
  console.error('Usage: npm run fake-update:on   or   npm run fake-update:off');
  process.exit(1);
}

const { setFakeUpdateEnabled } = require(path.join(ROOT, 'server/utils/ossUpdate.js'));
const { getPool } = require(path.join(ROOT, 'server/db/pool.js'));

try {
  await setFakeUpdateEnabled(mode === 'on');
  if (mode === 'on') {
    console.log('Test update is on. Refresh the Updates page to try it. The current version stays installed.');
  } else {
    console.log('Test update is off. The Updates page no longer offers it.');
  }
} catch (err) {
  console.error(err.message || 'Could not change the test update.');
  process.exitCode = 1;
} finally {
  await getPool().end().catch(() => {});
}
