const logger = require('./logger');

/** Wrap an async route so failures always end as a JSON error response. */
function routeHandler(event, fallbackMessage, handler) {
  return async (req, res, next) => {
    try {
      await handler(req, res, next);
    } catch (err) {
      const status = Number(err?.status);
      if (status >= 400 && status < 500 && !err.isAxiosError && !err.response) {
        if (!res.headersSent) res.status(status).json({ error: err.message || fallbackMessage, code: err.code });
        return;
      }
      logger.error(event, { ...logger.requestFields(req), ...logger.errorFields(err) });
      if (!res.headersSent) res.status(500).json({ error: fallbackMessage });
    }
  };
}

function readString(value, max = 1024) {
  if (typeof value !== 'string') return '';
  return value.length > max ? '' : value;
}

module.exports = { routeHandler, readString };
