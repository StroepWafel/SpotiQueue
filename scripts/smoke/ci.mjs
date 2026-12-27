import { waitForHealth } from './lib.mjs';
import { spawn } from 'child_process';
import path from 'path';
import { fileURLToPath } from 'url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const root = path.resolve(__dirname, '../..');

function runNode(scriptRel) {
  return new Promise((resolve, reject) => {
    const child = spawn(process.execPath, [path.join(root, scriptRel)], {
      cwd: root,
      env: process.env,
      stdio: 'inherit'
    });
    child.on('error', reject);
    child.on('exit', (code) => {
      if (code === 0) resolve();
      else reject(new Error(`${scriptRel} exited with code ${code}`));
    });
  });
}

async function main() {
  console.log('Waiting for /api/health…');
  let health;
  try {
    health = await waitForHealth();
  } catch (err) {
    console.error(
      'Health check failed. If CI just started the server, see the Start server step log at /tmp/spotiqueue-smoke-server.log'
    );
    throw err;
  }
  console.log('Health OK:', JSON.stringify(health));

  console.log('Seeding smoke instance…');
  await runNode('scripts/smoke/seed.mjs');

  console.log('Running smoke checks…');
  await runNode('scripts/smoke/run.mjs');
}

main().catch((err) => {
  console.error(err.message || err);
  process.exit(1);
});
