const { describe, it, beforeEach, afterEach } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { FLAG_PATH, isMaintenanceMode, resetMaintenanceCache } = require('../utils/maintenance');

describe('maintenance mode', () => {
  let hadFlag = false;

  beforeEach(() => {
    resetMaintenanceCache();
    hadFlag = fs.existsSync(FLAG_PATH);
    if (hadFlag) fs.unlinkSync(FLAG_PATH);
  });

  afterEach(() => {
    resetMaintenanceCache();
    if (fs.existsSync(FLAG_PATH)) fs.unlinkSync(FLAG_PATH);
    if (hadFlag) fs.writeFileSync(FLAG_PATH, '');
  });

  it('is off when flag file is missing', () => {
    assert.equal(isMaintenanceMode(), false);
  });

  it('is on when flag file exists', () => {
    fs.writeFileSync(FLAG_PATH, '');
    assert.equal(isMaintenanceMode(), true);
  });
});
