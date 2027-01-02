const logger = require('./logger');

/** Log process-level failures and keep serving. */
function installProcessFatalHandlers(proc = process) {
  const dedupeWindowMs = 60_000;
  const recentFatals = new Map();

  const logFatal = (event, err) => {
    const errFields = err instanceof Error ? logger.errorFields(err) : { message: String(err) };
    const dedupeKey = `${event}:${errFields.message || ''}`.slice(0, 200);
    const now = Date.now();
    const last = recentFatals.get(dedupeKey);
    if (last != null && now - last < dedupeWindowMs) return;
    recentFatals.set(dedupeKey, now);
    logger.error(event, { ...errFields, fatal: true, recovery: 'process_continues' });
  };

  proc.on('uncaughtException', (err) => logFatal('uncaught_exception', err));
  proc.on('unhandledRejection', (reason) => logFatal('unhandled_rejection', reason));
  proc.on('beforeExit', (code) => {
    if (code !== 0) logger.warn('process_before_exit', { code });
  });
}

function shutdownGraceMs() {
  const n = parseInt(process.env.SHUTDOWN_GRACE_MS || '25000', 10);
  return Number.isFinite(n) && n > 0 ? n : 25000;
}

/** Drain open connections on SIGTERM or SIGINT, then exit. */
function installGracefulShutdown(server, { proc = process, onShutdown } = {}) {
  let shuttingDown = false;
  const graceMs = shutdownGraceMs();

  const shutdown = (signal) => {
    if (shuttingDown) return;
    shuttingDown = true;
    logger.info('server_shutdown_started', { signal, graceMs });
    try {
      onShutdown?.();
    } catch (err) {
      logger.error('server_shutdown_hook_error', logger.errorFields(err));
    }
    server.close((err) => {
      if (err) {
        logger.error('server_shutdown_error', logger.errorFields(err));
        proc.exit(1);
        return;
      }
      logger.info('server_shutdown_complete');
      proc.exit(0);
    });
    server.closeIdleConnections?.();
    setTimeout(() => {
      logger.warn('server_shutdown_forced', { graceMs });
      proc.exit(1);
    }, graceMs).unref();
  };

  proc.on('SIGTERM', () => shutdown('SIGTERM'));
  proc.on('SIGINT', () => shutdown('SIGINT'));
  return shutdown;
}

module.exports = { installProcessFatalHandlers, installGracefulShutdown, shutdownGraceMs };
