const { describe, it } = require('node:test');
const assert = require('node:assert/strict');
const {
  isMaintenancePage503,
  isMaintenance503,
  shouldSkipRequest
} = require('../middleware/requestLogger');

describe('requestLogger', () => {
  it('skips logging for maintenance.html 503 during deploy', () => {
    const req = {
      path: '/maintenance.html',
      originalUrl: '/maintenance.html?return=%2Fvurjvmf%2Fapi%2Fqueue%2Fcurrent'
    };
    assert.equal(isMaintenancePage503(req, 503), true);
    assert.equal(shouldSkipRequest(req, 503, {}), true);
  });

  it('skips API 503 when maintenance middleware marked the response', () => {
    const req = {
      path: '/party/api/queue/current',
      originalUrl: '/party/api/queue/current'
    };
    const res = { locals: { spotiqueueMaintenanceResponse: true } };
    assert.equal(isMaintenance503(res, 503), true);
    assert.equal(shouldSkipRequest(req, 503, res), true);
  });

  it('still logs other 503 responses', () => {
    const req = { path: '/api/platform/session', originalUrl: '/api/platform/session' };
    assert.equal(isMaintenancePage503(req, 503), false);
    assert.equal(shouldSkipRequest(req, 503, {}), false);
  });

  it('still logs maintenance.html when not 503', () => {
    const req = { path: '/maintenance.html', originalUrl: '/maintenance.html' };
    assert.equal(isMaintenancePage503(req, 200), false);
    assert.equal(shouldSkipRequest(req, 200, {}), false);
  });
});
