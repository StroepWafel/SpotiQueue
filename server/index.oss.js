require('./utils/expressAsyncPatch');
const express = require('express');
const cors = require('cors');
const cookieParser = require('cookie-parser');
const path = require('path');
require('dotenv').config();

const { initDatabase } = require('./db');
const { createSessionMiddleware } = require('./sessionMiddleware');
const { instanceResolver } = require('./middleware/instanceResolver');
const { assertHardenedSecrets, isHardenedRuntime } = require('./utils/runtime');
const { getPublicOrigin } = require('./utils/domains');
const logger = require('./utils/logger');
const { isSaasOnlyPagePath } = require('./ossProductSurface');

const fingerprintRouter = require('./routes/fingerprint');
const queueRouter = require('./routes/queue');
const { processExpiredPendingQueues } = require('./routes/queue');
const nowPlayingRouter = require('./routes/nowPlaying');
const adminRouter = require('./routes/admin');
const configRouter = require('./routes/config');
const authRouter = require('./routes/auth');
const githubAuthRouter = require('./routes/github-auth');
const googleAuthRouter = require('./routes/google-auth');
const prequeueRouter = require('./routes/prequeue');
const platformAuthRouter = require('./routes/platform-auth');
const platformInstancesRouter = require('./routes/platform-instances');
const accountRouter = require('./routes/account');
const statusRouter = require('./routes/status');
const songListsRouter = require('./routes/song-lists');
const guestLocalAuthRouter = require('./routes/guest-local-auth');
const guestHostAccessRouter = require('./routes/guest-host-access');
const oauthLinkConsentRouter = require('./routes/oauth-link-consent');
const ossReleasesRouter = require('./routes/oss-releases');

assertHardenedSecrets();
const PORT = parseInt(process.env.PORT, 10) || 5000;
const app = express();
app.set('trust proxy', 1);

async function bootstrap() {
  await initDatabase();
  const sessionMiddleware = createSessionMiddleware();

  app.use(cors({ origin: getPublicOrigin(), credentials: true }));
  app.post(
    '/api/platform/releases/github-webhook',
    express.raw({ type: 'application/json' }),
    ossReleasesRouter.handleGithubWebhook
  );
  app.use(express.json());
  app.use(cookieParser());
  app.use(sessionMiddleware);

  app.use('/api', statusRouter);
  app.use('/api/platform', platformAuthRouter);
  app.use('/api/platform/releases', ossReleasesRouter);
  app.use('/api/platform/instances', platformInstancesRouter);
  app.use('/api/platform/account', accountRouter);

  const instanceApi = express.Router({ mergeParams: true });
  instanceApi.use(instanceResolver);
  instanceApi.use('/fingerprint', fingerprintRouter);
  instanceApi.use('/queue', queueRouter);
  instanceApi.use('/now-playing', nowPlayingRouter);
  instanceApi.use('/admin', adminRouter);
  instanceApi.use('/config', configRouter);
  instanceApi.use('/auth', authRouter);
  instanceApi.use('/github', githubAuthRouter);
  instanceApi.use('/google', googleAuthRouter);
  instanceApi.use('/prequeue', prequeueRouter);
  instanceApi.use('/song-lists', songListsRouter);
  instanceApi.use('/guest-local-auth', guestLocalAuthRouter);
  instanceApi.use('/guest', guestHostAccessRouter);
  instanceApi.use('/oauth-link-consent', oauthLinkConsentRouter);
  app.use('/:instanceSlug/api', instanceApi);

  // Locked OSS exclusions: no Public API v1 or integrator surfaces (see docs/API.md).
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
    res.json({ ok: true, hardened: isHardenedRuntime(), origin: getPublicOrigin() });
  });

  if (process.env.NODE_ENV !== 'production') {
    app.get('/', (req, res) => {
      res.type('html').send(`<!DOCTYPE html>
<html><head><title>SpotiQueue OSS</title></head>
<body style="font-family:system-ui;padding:2rem;max-width:40rem">
<h1>SpotiQueue OSS (dev)</h1>
<p>API: <code>http://localhost:${PORT}/api/health</code></p>
<p>Instance API: <code>http://localhost:${PORT}/&lt;slug&gt;/api/...</code></p>
<ul>
<li>Guest client (Vite): port 3000 — open <code>/&lt;slug&gt;</code></li>
<li>Instance admin (Vite): port 3002 — open <code>/&lt;slug&gt;/admin</code></li>
<li>Account (Vite): port 3003 — <code>/account</code></li>
</ul>
</body></html>`);
    });
  }

  if (process.env.NODE_ENV === 'production') {
    const clientBuild = path.join(__dirname, '../client/build');
    const adminBuild = path.join(__dirname, '../admin/build');
    const authBuild = path.join(__dirname, '../auth/build');
    app.use('/account', express.static(authBuild));
    app.get('/account/*', (req, res) => res.sendFile(path.join(authBuild, 'index.html')));
    app.use('/_admin', express.static(adminBuild, { index: false }));
    app.get('/:instanceSlug/admin', (req, res) => res.sendFile(path.join(adminBuild, 'index.html')));
    app.get('/:instanceSlug/admin/*', (req, res) => res.sendFile(path.join(adminBuild, 'index.html')));
    app.use(express.static(clientBuild));
    app.get('/:instanceSlug/display', (req, res) => res.sendFile(path.join(clientBuild, 'index.html')));
    app.get('/:instanceSlug/bigscreen', (req, res) => res.sendFile(path.join(clientBuild, 'index.html')));
    app.get('/:instanceSlug/songs', (req, res) => res.sendFile(path.join(clientBuild, 'index.html')));
    app.get('/:instanceSlug/oauth/link-consent', (req, res) => res.sendFile(path.join(clientBuild, 'index.html')));
    app.get('/:instanceSlug', (req, res, next) => {
      if (req.path.startsWith('/api')) return next();
      res.sendFile(path.join(clientBuild, 'index.html'));
    });
  }

  app.use((err, req, res, next) => {
    logger.error('express_unhandled_error', { ...logger.requestFields(req), ...logger.errorFields(err) });
    if (!res.headersSent) res.status(500).json({ error: 'Internal server error' });
    else next(err);
  });

  setInterval(() => {
    processExpiredPendingQueues().catch((err) => {
      logger.error('process_expired_pending_queues', logger.errorFields(err));
    });
  }, 1000);

  app.listen(PORT, () => {
    logger.info('server_started', { port: PORT, mode: 'oss', origin: getPublicOrigin() });
  });
}

bootstrap().catch((err) => {
  logger.error('server_start_failed', logger.errorFields(err));
  process.exit(1);
});

module.exports = app;