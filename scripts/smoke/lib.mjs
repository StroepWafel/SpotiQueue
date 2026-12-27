/** Shared helpers for HTTP and SPA smoke checks. */
import http from 'node:http';

export const baseUrl = () => (process.env.SMOKE_BASE_URL || 'http://127.0.0.1:3000').replace(/\/$/, '');
export const smokeSlug = () => (process.env.SMOKE_INSTANCE_SLUG || 'smoketest').toLowerCase();
export const smokeOwnerEmail = () => (process.env.SMOKE_OWNER_EMAIL || 'smoke-owner@ci.local').toLowerCase();
export const smokeOwnerPassword = () => process.env.SMOKE_OWNER_PASSWORD || 'smoke-ci-password-not-for-prod';
export const queueApi = (path) => `/${smokeSlug()}/api${path}`;

export function assert(condition, message) {
  if (!condition) throw new Error(message || 'assertion failed');
}

export function assertEq(actual, expected, label) {
  if (actual !== expected) throw new Error(`${label || 'value'}: expected ${JSON.stringify(expected)}, got ${JSON.stringify(actual)}`);
}

export function assertKeys(obj, keys, label = 'body') {
  assert(obj && typeof obj === 'object', `${label} is not an object`);
  for (const key of keys) assert(Object.prototype.hasOwnProperty.call(obj, key), `${label} missing key "${key}"`);
}

export async function request(method, path, opts = {}) {
  const target = new URL(`${baseUrl()}${path}`);
  const headers = {
    Accept: 'application/json, text/html, */*',
    Connection: 'close',
    'X-Forwarded-Proto': 'https',
    ...(opts.cookie ? { Cookie: opts.cookie } : {}),
    ...(opts.headers || {})
  };
  let body;
  if (opts.body !== undefined) {
    body = typeof opts.body === 'string' ? opts.body : JSON.stringify(opts.body);
    headers['Content-Type'] = 'application/json';
    headers['Content-Length'] = Buffer.byteLength(body);
  }
  const res = await new Promise((resolve, reject) => {
    const req = http.request({ hostname: target.hostname, port: target.port || 80, path: `${target.pathname}${target.search}`, method, headers }, (incoming) => {
      const chunks = [];
      incoming.on('data', (c) => chunks.push(c));
      incoming.on('end', () => resolve({ status: incoming.statusCode || 0, headers: incoming.headers, raw: Buffer.concat(chunks).toString('utf8') }));
    });
    req.setTimeout(30000, () => req.destroy(new Error(`${method} ${path} timed out`)));
    req.on('error', reject);
    if (body) req.write(body);
    req.end();
  });
  const contentType = String(res.headers['content-type'] || '');
  let json = null;
  if (contentType.includes('application/json')) {
    try { json = JSON.parse(res.raw); } catch { json = null; }
  }
  return { ...res, json, contentType };
}

export async function expectStatus(method, path, expected, opts = {}) {
  const res = await request(method, path, opts);
  assertEq(res.status, expected, `${method} ${path} ${res.status === expected ? '' : res.raw.slice(0, 200)}`);
  return res;
}

export async function expectError(method, path, expected, opts = {}) {
  const res = await expectStatus(method, path, expected, opts);
  assert(res.json && typeof res.json.error === 'string', `${method} ${path} did not return a JSON error`);
  return res;
}

export function cookiesFrom(res) {
  return (res.headers['set-cookie'] || []).map((c) => c.split(';')[0]).join('; ');
}

let ownerCookie = null;
export async function loginSmokeOwner() {
  if (ownerCookie) return ownerCookie;
  const res = await expectStatus('POST', '/api/platform/login/email', 200, {
    body: { email: smokeOwnerEmail(), password: smokeOwnerPassword(), remember: false }
  });
  assert(!res.json.requiresTotp && !res.json.requiresWebAuthn, 'smoke owner requires a second factor');
  ownerCookie = cookiesFrom(res);
  assert(ownerCookie, 'smoke owner login set no cookie');
  return ownerCookie;
}

export const isHtml = (res) => res.contentType.includes('text/html');

export async function waitForHealth({ timeoutMs = 120_000, intervalMs = 1500 } = {}) {
  const deadline = Date.now() + timeoutMs;
  let lastErr = null;
  while (Date.now() < deadline) {
    try {
      const res = await request('GET', '/api/health');
      if (res.status === 200 && res.json?.ok === true) return res.json;
      lastErr = new Error(`health status ${res.status}: ${res.raw.slice(0, 200)}`);
    } catch (err) {
      lastErr = err;
    }
    await new Promise((r) => setTimeout(r, intervalMs));
  }
  throw new Error(`Timed out waiting for /api/health: ${lastErr?.message || lastErr}`);
}
