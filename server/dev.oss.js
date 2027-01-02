require('./utils/expressAsyncPatch');
require('dotenv').config();
const { installProcessFatalHandlers, installGracefulShutdown } = require('./utils/processLifecycle');
installProcessFatalHandlers();
if (!process.env.PORT) process.env.PORT = '3000';

const http = require('http');
const { createOssApp, attachOssErrorHandler, startOssBackgroundJobs } = require('./createOssApp');
const { attachViteDevMiddleware } = require('./viteDevMiddleware');
const { getPublicOrigin } = require('./utils/domains');
const logger = require('./utils/logger');
const { isHardenedRuntime } = require('./utils/runtime');

const PORT = parseInt(process.env.PORT, 10) || 3000;

async function main() {
  if (!process.env.NODE_ENV) process.env.NODE_ENV = 'development';

  const app = await createOssApp({ unifiedDev: true });
  const server = http.createServer(app);
  await attachViteDevMiddleware(app, server);
  attachOssErrorHandler(app);
  const stopJobs = startOssBackgroundJobs();

  server.listen(PORT, () => {
    logger.info('server_started', {
      port: PORT,
      mode: 'oss-unified-dev',
      origin: getPublicOrigin(),
      hardened: isHardenedRuntime(),
      logLevel: process.env.LOG_LEVEL || 'info'
    });
  });
  installGracefulShutdown(server, {
    onShutdown: () => {
      stopJobs();
      server.closeAllConnections?.();
    }
  });
}

main().catch((err) => {
  logger.error('server_start_failed', logger.errorFields(err));
  process.exit(1);
});