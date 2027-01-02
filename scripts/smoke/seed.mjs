/** Seed the smoke admin and queue in a throwaway CI database. */
import { createRequire } from 'node:module';
import { smokeSlug, smokeOwnerEmail, smokeOwnerPassword } from './lib.mjs';

const require = createRequire(import.meta.url);
const { query, queryOne } = require('../../server/db/pool.js');
const { seedDefaultInstanceConfig } = require('../../server/db.js');
const { hashPassword } = require('../../server/utils/password.js');

async function seed() {
  const email = smokeOwnerEmail();
  const other = await queryOne('SELECT email FROM users WHERE email <> $1 LIMIT 1', [email]);
  if (other) throw new Error('Refusing to seed a database that already has another account');
  const hash = await hashPassword(smokeOwnerPassword());
  const owner = await queryOne(
    `INSERT INTO users (email, password_hash, role, email_verified_at) VALUES ($1, $2, 'platform_admin', NOW())
     ON CONFLICT (email) DO UPDATE SET password_hash = EXCLUDED.password_hash, totp_enabled_at = NULL
     RETURNING id`,
    [email, hash]
  );
  const instance = await queryOne(
    `INSERT INTO instances (slug, owner_user_id, display_name, status) VALUES ($1, $2, 'Smoke queue', 'active')
     ON CONFLICT (slug) DO UPDATE SET owner_user_id = EXCLUDED.owner_user_id, status = 'active'
     RETURNING id`,
    [smokeSlug(), owner.id]
  );
  await seedDefaultInstanceConfig(instance.id);
  await query(`UPDATE instance_config SET value = 'false' WHERE instance_id = $1 AND key = 'fingerprinting_enabled'`, [instance.id]);
  console.log(`Seeded smoke queue ${smokeSlug()}`);
}

seed().then(() => process.exit(0)).catch((err) => {
  console.error('Smoke seed failed:', err.message || err);
  process.exit(1);
});
