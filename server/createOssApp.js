const express = require('express');
const cors = require('cors');
const cookieParser = require('cookie-parser');
const path = require('path');

const { initDatabase } = require('./db');
const { createSessionMiddleware } = require('./sessionMiddleware');
const { instanceResolver, instanceExists } = require('./middleware/instanceResolver');
const { assertHardenedSecrets, isHardenedRuntime, allowInsecureDev } = require('./utils/runtime');
const { securityHeadersMiddleware } = require('./middleware/securityHeaders');
const { requestLoggerMiddleware } = require('./middleware/requestLogger');
const { maintenanceMiddleware, sendMaintenancePage, isMaintenanceMode, isApiPath } = require('./utils/maintenance');
const { getPublicOrigin, RESERVED_SLUGS } = require('./utils/domains');
const logger = require('./utils/logger');
const { isSaasOnlyPagePath } = require('./ossProductSurface');

const fingerprintRouter = require('./routes/fingerprint');
const queueRouter = require('./routes/queue');
const { processAllPlaybackAdvances, markInstanceSeen } = require('./utils/localQueue');
const { recordGuestFingerprintActivityMiddleware } = require('./utils/fingerprintActivity');
const nowPlayingRouter = require('./routes/nowPlaying');
const albumArtRouter = require('./routes/albumArt');
const adminRouter = require('./routes/admin');
const configRouter = require('./routes/config');
const authRouter = require('./routes/auth');
const githubAuthRouter = require('./routes/github-auth');
const googleAuthRouter = require('./routes/google-auth');
const oauthCallbacksRouter = require('./routes/oauth-callbacks');
const prequeueRouter = require('./routes/prequeue');
const platformAuthRouter = require('./routes/platform-auth');
const platformInstancesRouter = require('./routes/platform-instances');
const accountRouter = require('./routes/account');
const statusRouter = require('./routes/status');
const songListsRouter = require('./routes/song-lists');
const oauthLinkConsentRouter = require('./routes/oauth-link-consent');
const ossReleasesRouter = require('./routes/oss-releases');
const { registerRootRedirectRoutes } = require('./utils/defaultQueueRedirect');

assertHardenedSecrets();

/** Only the public origin may make credentialed cross-origin calls. */
function corsOrigin(origin, callback) {
  if (!origin) return callback(null, true);
  const allowed = [getPublicOrigin()];
  if (!isHardenedRuntime()) {
    for (const port of [3000, 3002, 3003]) {
      allowed.push(`http://localhost:${port}`, `http://127.0.0.1:${port}`);
    }
  }
  if (allowed.includes(origin)) return callback(null, true);
  if (!isHardenedRuntime() && allowInsecureDev()) return callback(null, true);
  return callback(null, false);
}

/**
 * @param {{ unifiedDev?: boolean }} [options]
 * @returns {Promise<import('express').Express>}
 */
async function createOssApp(options = {}) {
  const unifiedDev = !!options.unifiedDev;
  await initDatabase();

  const app = express();
  app.set('trust proxy', 1);

  const sessionMiddleware = createSessionMiddleware();

  app.use(securityHeadersMiddleware({ dev: unifiedDev }));
  app.use(requestLoggerMiddleware);
  app.use(cors({ origin: corsOrigin, credentials: true }));
  app.post(
    '/api/platform/releases/github-webhook',
    express.raw({ type: 'application/json' }),
    ossReleasesRouter.handleGithubWebhook
  );
  app.use(express.json());
  app.use(cookieParser());
  app.use(sessionMiddleware);
  app.use(maintenanceMiddleware);
  app.get('/maintenance.html', (req, res) => sendMaintenancePage(res, { status: 200 }));

  app.use('/api', statusRouter);
  app.use('/api/platform', platformAuthRouter);
  app.use('/api/platform/releases', ossReleasesRouter);
  app.use('/api/platform/instances', platformInstancesRouter);
  app.use('/api/platform/account', accountRouter);
  app.use('/api/oauth', oauthCallbacksRouter);

  const instanceApi = express.Router({ mergeParams: true });
  instanceApi.use(instanceResolver);
  instanceApi.use((req, res, next) => {
    if (req.instance?.id) markInstanceSeen(req.instance.id);
    next();
  });
  instanceApi.use(recordGuestFingerprintActivityMiddleware);
  instanceApi.use('/fingerprint', fingerprintRouter);
  instanceApi.use('/queue', queueRouter);
  instanceApi.use('/now-playing', nowPlayingRouter);
  instanceApi.use('/album-art', albumArtRouter);
  instanceApi.use('/admin', adminRouter);
  instanceApi.use('/config', configRouter);
  instanceApi.use('/auth', authRouter);
  instanceApi.use('/github', githubAuthRouter);
  instanceApi.use('/google', googleAuthRouter);
  instanceApi.use('/prequeue', prequeueRouter);
  instanceApi.use('/song-lists', songListsRouter);
  instanceApi.use('/oauth-link-consent', oauthLinkConsentRouter);
  app.use('/:instanceSlug/api', instanceApi);

  app.use('/api/v1', (req, res) => {
    res.status(404).json({ error: 'Public API v1 is not available in the OSS build' });
  });

  app.use((req, res, next) => {
    if (req.method !== 'GET' && req.method !== 'HEAD') return next();
    if (isSaasOnlyPagePath(req.path)) {
      return res.status(404).type('text/plain').send('Not found');
    }
    next();
  });

  app.get('/api/health', (req, res) => {
    res.json({
      ok: true,
      maintenance: isMaintenanceMode(),
      mode: process.env.NODE_ENV === 'production' ? 'production' : 'development',
      hardened: isHardenedRuntime(),
      origin: getPublicOrigin()
    });
  });

  if (unifiedDev || process.env.NODE_ENV === 'production') {
    registerRootRedirectRoutes(app);
  } else if (process.env.NODE_ENV !== 'production') {
    const port = parseInt(process.env.PORT, 10) || 5000;
    app.get('/', (req, res) => {
      res.type('html').send(`<!DOCTYPE html>
<html><head><title>SpotiQueue OSS</title></head>
<body style="font-family:system-ui;padding:2rem;max-width:40rem">
<h1>SpotiQueue OSS (API-only dev)</h1>
<p>API: <code>http://localhost:${port}/api/health</code></p>
<p>Instance API: <code>http://localhost:${port}/&lt;slug&gt;/api/...</code></p>
<p>Use <code>npm run dev</code> for unified UI on one port, or <code>npm run dev:split</code> for separate Vite ports.</p>
</body></html>`);
    });
  }

  if (process.env.NODE_ENV === 'production') {
    attachOssProductionSpa(app);
  }

  return app;
}

function attachOssErrorHandler(app) {
  app.use((req, res, next) => {
    if (isApiPath(req.path)) return res.status(404).json({ error: 'Not found' });
    next();
  });
  app.use((err, req, res, next) => {
    logger.error('express_unhandled_error', { ...logger.requestFields(req), ...logger.errorFields(err) });
    if (!res.headersSent) res.status(500).json({ error: 'Internal server error' });
    else next(err);
  });
}

/** Serve a queue page shell, with HTTP 404 when the queue does not exist. */
function sendQueuePage(indexPath, exists = instanceExists) {
  return async (req, res, next) => {
    try {
      if (!(await exists(req.params.instanceSlug))) res.status(404);
      res.sendFile(indexPath);
    } catch (err) {
      next(err);
    }
  };
}

function attachOssProductionSpa(app) {
  const clientBuild = path.join(__dirname, '../client/build');
  const adminBuild = path.join(__dirname, '../admin/build');
  const authBuild = path.join(__dirname, '../auth/build');
  const clientPage = sendQueuePage(path.join(clientBuild, 'index.html'));
  const adminPage = sendQueuePage(path.join(adminBuild, 'index.html'));
  // registerRootRedirectRoutes already mounted GET / before static assets.
  app.use('/account', express.static(authBuild));
  app.get('/account/*', (req, res) => res.sendFile(path.join(authBuild, 'index.html')));
  app.use('/_admin', express.static(adminBuild, { index: false }));
  app.get('/:instanceSlug/admin', adminPage);
  app.get('/:instanceSlug/admin/*', adminPage);
  app.use(express.static(clientBuild));
  app.get('/:instanceSlug/display', clientPage);
  app.get('/:instanceSlug/bigscreen', clientPage);
  app.get('/:instanceSlug/songs', clientPage);
  app.get('/:instanceSlug/oauth/link-consent', clientPage);
  app.get('/:instanceSlug', (req, res, next) => {
    if (req.path.startsWith('/api')) return next();
    return clientPage(req, res, next);
  });
}

function startOssBackgroundJobs() {
  const timers = [
    setInterval(() => {
      processAllPlaybackAdvances().catch((err) => {
        logger.error('playback_advance_tick_failed', logger.errorFields(err));
      });
    }, 2000)
  ];
  return () => timers.forEach(clearInterval);
}

function isReservedOrPlatformPath(segment) {
  return RESERVED_SLUGS.has(String(segment || '').toLowerCase());
}

/** @param {string} pathname */
function isAdminPagePath(pathname) {
  const match = pathname.match(/^\/([^/]+)\/admin(\/.*)?$/);
  if (!match) return false;
  return !isReservedOrPlatformPath(match[1]);
}

/** Client SPA page paths (match production static routes). */
function isClientPagePath(pathname) {
  if (!pathname || pathname === '/') return false;
  if (pathname.startsWith('/account')) return false;
  if (pathname.startsWith('/_admin')) return false;
  if (pathname.startsWith('/api')) return false;
  if (isAdminPagePath(pathname)) return false;

  const match = pathname.match(/^\/([^/]+)(\/.*)?$/);
  if (!match) return false;
  if (isReservedOrPlatformPath(match[1])) return false;

  const rest = match[2] || '';
  if (!rest || rest === '/') return true;
  const sub = rest.replace(/\/$/, '');
  return (
    sub === '/display' ||
    sub === '/bigscreen' ||
    sub === '/songs' ||
    sub === '/oauth/link-consent' ||
    sub.startsWith('/oauth/link-consent/')
  );
}

/** Vite dev asset paths for the guest client (base `/`). */
function isClientViteAssetPath(pathname) {
  return (
    pathname.startsWith('/@vite') ||
    pathname.startsWith('/@fs') ||
    pathname.startsWith('/@id') ||
    pathname.startsWith('/node_modules') ||
    pathname.startsWith('/src') ||
    pathname === '/favicon.ico'
  );
}

module.exports = {
  createOssApp,
  corsOrigin,
  attachOssProductionSpa,
  sendQueuePage,
  attachOssErrorHandler,
  startOssBackgroundJobs,
  isAdminPagePath,
  isClientPagePath,
  isClientViteAssetPath
};