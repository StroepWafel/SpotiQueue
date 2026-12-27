require('./utils/expressAsyncPatch');
require('dotenv').config();
const { installProcessFatalHandlers, installGracefulShutdown } = require('./utils/processLifecycle');
installProcessFatalHandlers();

const { createOssApp, attachOssErrorHandler, startOssBackgroundJobs } = require('./createOssApp');
const { getPublicOrigin } = require('./utils/domains');
const logger = require('./utils/logger');
const { isHardenedRuntime } = require('./utils/runtime');

const PORT = parseInt(process.env.PORT, 10) || 5000;

async function bootstrap() {
  const app = await createOssApp({ unifiedDev: false });
  attachOssErrorHandler(app);
  const stopJobs = startOssBackgroundJobs();

  const server = app.listen(PORT, () => {
    logger.info('server_started', {
      port: PORT,
      mode: 'oss',
      origin: getPublicOrigin(),
      hardened: isHardenedRuntime(),
      logLevel: process.env.LOG_LEVEL || 'info'
    });
  });
  installGracefulShutdown(server, { onShutdown: stopJobs });
}

bootstrap().catch((err) => {
  logger.error('server_start_failed', logger.errorFields(err));
  process.exit(1);
});

module.exports = {};