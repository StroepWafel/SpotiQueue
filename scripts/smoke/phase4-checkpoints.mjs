#!/usr/bin/env node
/**
 * Phase 4 smoke: OSS surface exclusions and core health endpoints.
 *
 * Env:
 *   SMOKE_ORIGIN=http://localhost:5000
 *   SMOKE_SLUG=my-queue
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
  checks.push(['GET /api/health', await get('/api/health')]);
  checks.push(['GET /api/status', await get('/api/status')]);
  checks.push(['GET /api/v1 (expect 404)', await get('/api/v1/demo/queue')]);
  checks.push(['GET /gallery (expect 404)', await get('/gallery')]);
  checks.push(['GET /terms (expect 404)', await get('/terms')]);
  checks.push([`GET /${slug}/api/config/public`, await get(`/${slug}/api/config/public`)]);

  let failed = 0;
  for (const [name, result] of checks) {
    let ok;
    if (name.includes('expect 404')) {
      ok = result.status === 404;
    } else if (name.includes('config/public')) {
      ok = result.status >= 200 && result.status < 500;
    } else {
      ok = result.status >= 200 && result.status < 500;
    }
    console.log(`${ok ? 'OK' : 'FAIL'} ${name} -> ${result.status}`);
    if (!ok) failed += 1;
  }

  if (failed) process.exit(1);
}

run().catch((err) => {
  console.error(err);
  process.exit(1);
});