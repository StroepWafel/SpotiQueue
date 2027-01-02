#!/usr/bin/env node
/**
 * Production frontend build. Set SPOTIQUEUE_BUILD_OUT_DIR=build.next during an update
 * so the live server keeps serving build/ until the swap.
 */
import { spawnSync } from 'node:child_process';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const OUT = process.env.SPOTIQUEUE_BUILD_OUT_DIR || 'build';

for (const name of ['client', 'admin', 'auth']) {
  const cwd = path.join(ROOT, name);
  process.stdout.write(`==> ${name} vite build -> ${OUT}\n`);
  const vite = path.join(cwd, 'node_modules/vite/bin/vite.js');
  const result = spawnSync(process.execPath, [vite, 'build', '--outDir', OUT, '--emptyOutDir'], {
    cwd,
    stdio: 'inherit',
    env: { ...process.env, NODE_ENV: 'production' }
  });
  if (result.status !== 0) process.exit(result.status ?? 1);
}
