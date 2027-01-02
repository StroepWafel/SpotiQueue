const test = require('node:test');
const assert = require('node:assert/strict');
const EventEmitter = require('events');
const express = require('express');

process.env.LOG_LEVEL = 'error';

async function withApp(setup, fn) {
  const app = express();
  setup(app);
  const server = app.listen(0);
  try {
    await fn(`http://127.0.0.1:${server.address().port}`);
  } finally {
    server.closeAllConnections();
    await new Promise((r) => server.close(r));
  }
}

test('security headers set a CSP and hide Express', async () => {
  const { securityHeadersMiddleware } = require('../middleware/securityHeaders');
  await withApp((app) => {
    app.use(securityHeadersMiddleware());
    app.get('/', (req, res) => res.send('ok'));
  }, async (base) => {
    const res = await fetch(base);
    const csp = res.headers.get('content-security-policy');
    assert.match(csp, /frame-ancestors 'none'/);
    assert.match(csp, /i\.scdn\.co/);
    assert.equal(res.headers.get('x-powered-by'), null);
  });
});

test('maintenance mode answers API calls with 503 and redirects pages', async () => {
  const m = require('../utils/maintenance');
  process.env.MAINTENANCE_MODE = '1';
  m.resetMaintenanceCache();
  try {
    await withApp((app) => app.use(m.maintenanceMiddleware), async (base) => {
      const health = await fetch(`${base}/api/health`);
      assert.equal(health.status, 503);
      assert.equal((await health.json()).maintenance, true);
      const api = await fetch(`${base}/party/api/queue/current`);
      assert.equal(api.status, 503);
      assert.equal((await api.json()).code, 'maintenance');
      const page = await fetch(`${base}/party/admin?p=config`, { redirect: 'manual' });
      assert.equal(page.status, 302);
      assert.equal(page.headers.get('location'), '/maintenance.html?return=%2Fparty%2Fadmin%3Fp%3Dconfig');
      const html = await fetch(`${base}/maintenance.html`);
      assert.equal(html.status, 503);
      assert.match(await html.text(), /SpotiQueue is updating/);
    });
  } finally {
    delete process.env.MAINTENANCE_MODE;
    m.resetMaintenanceCache();
  }
});

test('album art proxy only allows Spotify CDN https URLs', () => {
  const { isAllowedAlbumArtUrl } = require('../routes/albumArt');
  assert.equal(isAllowedAlbumArtUrl('https://i.scdn.co/image/abc'), true);
  assert.equal(isAllowedAlbumArtUrl('http://i.scdn.co/image/abc'), false);
  assert.equal(isAllowedAlbumArtUrl('https://evil.example/i.scdn.co'), false);
  assert.equal(isAllowedAlbumArtUrl('https://scdn.co.evil.example/x'), false);
});

test('Spotify app budget blocks after the window fills or a 429', () => {
  const r = require('../utils/spotifyAppRateLimit');
  for (let i = 0; i < r.maxCallsPerWindow(); i++) r.recordAppApiCall('app1');
  assert.equal(r.isAppBudgetExhausted('app1'), true);
  r.clearAppRateLimit('app1');
  assert.equal(r.isAppBudgetExhausted('app1'), false);
  r.noteAppRateLimited('app2', { response: { headers: { 'retry-after': '10' } } });
  assert.equal(r.isAppBlocked('app2'), true);
});

test('guest route limiter returns 429 JSON per queue', async () => {
  const { createSpotifyRouteRateLimit } = require('../middleware/platformSpotifyRateLimit');
  const limiter = createSpotifyRouteRateLimit({ windowMs: 60000, max: 1, message: 'Slow down' });
  await withApp((app) => {
    app.get('/:instanceSlug', limiter, (req, res) => res.json({ ok: true }));
  }, async (base) => {
    assert.equal((await fetch(`${base}/one`)).status, 200);
    const limited = await fetch(`${base}/one`);
    assert.equal(limited.status, 429);
    assert.deepEqual(await limited.json(), { error: 'Slow down' });
    assert.equal((await fetch(`${base}/two`)).status, 200);
  });
});

test('graceful shutdown closes the server once and exits', () => {
  const { installGracefulShutdown } = require('../utils/processLifecycle');
  const proc = new EventEmitter();
  const exits = [];
  proc.exit = (code) => exits.push(code);
  let closed = 0;
  let hooks = 0;
  installGracefulShutdown({ close: (cb) => { closed++; cb(); } }, { proc, onShutdown: () => hooks++ });
  proc.emit('SIGTERM');
  proc.emit('SIGINT');
  assert.equal(closed, 1);
  assert.equal(hooks, 1);
  assert.deepEqual(exits, [0]);
});

test('fatal handlers log without exiting', () => {
  const { installProcessFatalHandlers } = require('../utils/processLifecycle');
  const proc = new EventEmitter();
  proc.exit = () => assert.fail('should not exit');
  installProcessFatalHandlers(proc);
  proc.emit('unhandledRejection', new Error('boom'));
  proc.emit('uncaughtException', new Error('boom'));
});
