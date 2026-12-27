const fs = require('fs');
const path = require('path');
const { pathToFileURL } = require('url');
const logger = require('./utils/logger');
const {
  isAdminPagePath,
  isClientPagePath,
  isClientViteAssetPath
} = require('./createOssApp');

const REPO_ROOT = path.join(__dirname, '..');

async function importVite() {
  const viteEntry = path.join(REPO_ROOT, 'client/node_modules/vite/dist/node/index.js');
  if (!fs.existsSync(viteEntry)) {
    throw new Error(
      'Vite not found. Run npm run install:all (or install dependencies under client/, admin/, and auth/).'
    );
  }
  return import(pathToFileURL(viteEntry).href);
}

/**
 * @param {import('express').Express} app
 * @param {import('http').Server} httpServer
 */
async function attachViteDevMiddleware(app, httpServer) {
  process.env.SPOTIQUEUE_DEV_UNIFIED = '1';

  const { createServer } = await importVite();
  const sharedServer = {
    middlewareMode: 'html',
    hmr: { server: httpServer }
  };

  const authRoot = path.join(REPO_ROOT, 'auth');
  const clientRoot = path.join(REPO_ROOT, 'client');
  const adminRoot = path.join(REPO_ROOT, 'admin');

  const [authVite, clientVite, adminVite] = await Promise.all([
    createServer({
      configFile: path.join(authRoot, 'vite.config.js'),
      root: authRoot,
      cacheDir: path.join(authRoot, 'node_modules/.vite-unified'),
      server: sharedServer,
      appType: 'spa'
    }),
    createServer({
      configFile: path.join(clientRoot, 'vite.config.js'),
      root: clientRoot,
      cacheDir: path.join(clientRoot, 'node_modules/.vite-unified'),
      server: sharedServer,
      appType: 'spa'
    }),
    createServer({
      configFile: path.join(adminRoot, 'vite.config.js'),
      root: adminRoot,
      cacheDir: path.join(adminRoot, 'node_modules/.vite-unified'),
      server: sharedServer,
      appType: 'spa'
    })
  ]);

  const authIndex = path.join(authRoot, 'index.html');
  const adminIndex = path.join(adminRoot, 'index.html');
  const clientIndex = path.join(clientRoot, 'index.html');

  async function serveSpaHtml(vite, indexPath, req, res, next) {
    try {
      const template = fs.readFileSync(indexPath, 'utf-8');
      const html = await vite.transformIndexHtml(req.originalUrl, template);
      res.status(200).set({ 'Content-Type': 'text/html' }).end(html);
    } catch (err) {
      vite.ssrFixStacktrace(err);
      next(err);
    }
  }

  function runVite(vite, req, res, next) {
    vite.middlewares(req, res, next);
  }

  app.get('/account', (req, res, next) => {
    if (req.path !== '/account') return next();
    res.redirect(301, '/account/');
  });

  app.use((req, res, next) => {
    if (req.method !== 'GET' && req.method !== 'HEAD') return next();
    const pathname = req.path;

    if (pathname === '/account' || pathname.startsWith('/account/')) {
      return runVite(authVite, req, res, next);
    }
    if (pathname.startsWith('/_admin/') || pathname === '/_admin') {
      return runVite(adminVite, req, res, next);
    }
    if (isAdminPagePath(pathname)) {
      return serveSpaHtml(adminVite, adminIndex, req, res, next);
    }
    if (isClientPagePath(pathname) || isClientViteAssetPath(pathname)) {
      return runVite(clientVite, req, res, next);
    }
    return next();
  });

  const port = parseInt(process.env.PORT, 10) || 3000;
  app.get('/', (req, res) => {
    res.type('html').send(`<!DOCTYPE html>
<html><head><title>SpotiQueue OSS</title></head>
<body style="font-family:system-ui;padding:2rem;max-width:42rem">
<h1>SpotiQueue OSS (unified dev)</h1>
<p>Health: <code>${req.protocol}://${req.get('host')}/api/health</code></p>
<ul>
<li>Account: <code>/account/</code></li>
<li>Guest queue: <code>/{slug}</code></li>
<li>Instance admin: <code>/{slug}/admin</code></li>
<li>API: <code>/api/...</code> and <code>/{slug}/api/...</code></li>
</ul>
</body></html>`);
  });

  logger.info('vite_dev_middleware_ready', {
    authRoot,
    clientRoot,
    adminRoot,
    port
  });

  return { authVite, clientVite, adminVite };
}

module.exports = { attachViteDevMiddleware };