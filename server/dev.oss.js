require('./utils/expressAsyncPatch');
require('dotenv').config();
if (!process.env.PORT) process.env.PORT = '3000';

const http = require('http');
const { createOssApp, attachOssErrorHandler, startOssBackgroundJobs } = require('./createOssApp');
const { attachViteDevMiddleware } = require('./viteDevMiddleware');
const { getPublicOrigin } = require('./utils/domains');
const logger = require('./utils/logger');

const PORT = parseInt(process.env.PORT, 10) || 3000;

async function main() {
  if (!process.env.NODE_ENV) process.env.NODE_ENV = 'development';

  const app = await createOssApp({ unifiedDev: true });
  const server = http.createServer(app);
  await attachViteDevMiddleware(app, server);
  attachOssErrorHandler(app);
  startOssBackgroundJobs();

  server.listen(PORT, () => {
    logger.info('server_started', { port: PORT, mode: 'oss-unified-dev', origin: getPublicOrigin() });
  });
}

main().catch((err) => {
  logger.error('server_start_failed', logger.errorFields(err));
  process.exit(1);
});