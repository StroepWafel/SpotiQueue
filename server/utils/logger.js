const LEVELS = { debug: 0, info: 1, warn: 2, error: 3 };

const SENSITIVE_KEYS = new Set([
  'password',
  'passwordhash',
  'password_hash',
  'clientsecret',
  'client_secret',
  'refreshtoken',
  'refresh_token',
  'authorization',
  'cookie',
  'cookies',
  'session',
  'token',
  'accesstoken',
  'access_token',
  'secret',
  'encryption_key',
  'session_secret'
]);

function getLogLevel() {
  const configured = (process.env.LOG_LEVEL || 'info').toLowerCase();
  return LEVELS[configured] !== undefined ? configured : 'info';
}

function shouldLog(level) {
  return LEVELS[level] >= LEVELS[getLogLevel()];
}

function sanitizeValue(key, value) {
  if (value == null) return value;
  const normalizedKey = String(key).toLowerCase().replace(/[^a-z0-9_]/g, '');
  if (SENSITIVE_KEYS.has(normalizedKey)) return '[REDACTED]';
  if (typeof value === 'string' && value.length > 500) {
    return `${value.slice(0, 500)}…`;
  }
  return value;
}

function sanitizeFields(fields) {
  if (!fields || typeof fields !== 'object') return fields;
  const out = {};
  for (const [key, value] of Object.entries(fields)) {
    if (value && typeof value === 'object' && !Array.isArray(value)) {
      out[key] = sanitizeFields(value);
    } else {
      out[key] = sanitizeValue(key, value);
    }
  }
  return out;
}

function requestFields(req) {
  if (!req) return {};
  return {
    method: req.method,
    path: req.originalUrl || req.url,
    host: req.effectiveHost || req.headers?.host || null,
    ip: req.ip || req.connection?.remoteAddress || null,
    instanceSlug: req.instanceSlug || req.params?.instanceSlug || null,
    userId: req.session?.userId || null
  };
}

function errorFields(err) {
  if (!err) return {};
  const fields = { message: err.message || String(err) };
  if (getLogLevel() === 'debug' || process.env.NODE_ENV !== 'production') {
    fields.stack = err.stack;
  }
  if (err.code) fields.code = err.code;
  if (err.response?.status) fields.httpStatus = err.response.status;
  return fields;
}

function formatDevLine(level, event, fields) {
  const parts = [`${level.toUpperCase()}`, event];
  if (fields && Object.keys(fields).length > 0) {
    for (const [key, value] of Object.entries(fields)) {
      if (value == null || value === '') continue;
      parts.push(`${key}=${typeof value === 'object' ? JSON.stringify(value) : value}`);
    }
  }
  return parts.join(' ');
}

function write(level, event, fields = {}, force = false) {
  if (!force && !shouldLog(level)) return;

  const payload = {
    ts: new Date().toISOString(),
    level,
    event,
    ...sanitizeFields(fields)
  };

  const isProduction = process.env.NODE_ENV === 'production';
  const line = isProduction ? JSON.stringify(payload) : formatDevLine(level, event, payload);

  if (level === 'error') {
    process.stderr.write(`${line}\n`);
  } else {
    process.stdout.write(`${line}\n`);
  }
}

const logger = {
  debug: (event, fields) => write('debug', event, fields),
  info: (event, fields) => write('info', event, fields),
  warn: (event, fields) => write('warn', event, fields),
  error: (event, fields) => write('error', event, fields),
  always: (event, fields) => write('warn', event, fields, true),
  requestFields,
  errorFields
};

module.exports = logger;