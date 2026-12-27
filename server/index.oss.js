require('./utils/expressAsyncPatch');
require('dotenv').config();

const { createOssApp, attachOssErrorHandler, startOssBackgroundJobs } = require('./createOssApp');
const { getPublicOrigin } = require('./utils/domains');
const logger = require('./utils/logger');

const PORT = parseInt(process.env.PORT, 10) || 5000;

async function bootstrap() {
  const app = await createOssApp({ unifiedDev: false });
  attachOssErrorHandler(app);
  startOssBackgroundJobs();

  app.listen(PORT, () => {
    logger.info('server_started', { port: PORT, mode: 'oss', origin: getPublicOrigin() });
  });
}

bootstrap().catch((err) => {
  logger.error('server_start_failed', logger.errorFields(err));
  process.exit(1);
});

module.exports = {};