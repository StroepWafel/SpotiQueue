#!/usr/bin/env node
/**
 * Phase 2 smoke helpers (no Spotify credentials required).
 *
 * Env:
 *   SMOKE_ORIGIN=http://localhost:5000
 *   SMOKE_SLUG=my-queue
 *
 * Manual with live Spotify + Postgres:
 *   1. Guest: open /{slug}, add a track, vote on a guest-queued track.
 *   2. Admin: open /{slug}/admin (password or host session), Live queue -> Skip.
 */

const origin = process.env.SMOKE_ORIGIN || 'http://localhost:5000';
const slug = process.env.SMOKE_SLUG || 'demo';

async function get(path) {
  const res = await fetch(`${origin}${path}`);
  const text = await res.text();
  let json = null;
  try {
    json = JSON.parse(text);
  } catch {
  // ignore
}
  return { status: res.status, json, text };
}

const checks = [];

async function run() {
  checks.push(['GET /api/status', await get('/api/status')]);
  checks.push([`GET /api/health`, await get('/api/health')]);
  checks.push([`GET /${slug}/api/guest/host-access`, await get(`/${slug}/api/guest/host-access`)]);
  checks.push([`GET /${slug}/api/config/public`, await get(`/${slug}/api/config/public`)]);

  let failed = 0;
  for (const [name, result] of checks) {
    const ok = result.status >= 200 && result.status < 500;
    console.log(`${ok ? 'OK' : 'FAIL'} ${name} -> ${result.status}`);
    if (!ok) failed += 1;
  }

  if (failed) process.exit(1);
}

run().catch((err) => {
  console.error(err);
  process.exit(1);
});