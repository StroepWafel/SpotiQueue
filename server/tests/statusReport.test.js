const { describe, it } = require('node:test');
const assert = require('node:assert/strict');

const { probeProductionShells, PRODUCTION_SHELLS } = require('../utils/statusReport');

describe('statusReport', () => {
  it('reports each production shell id', () => {
    const result = probeProductionShells(true);
    assert.equal(typeof result.ok, 'boolean');
    assert.equal(PRODUCTION_SHELLS.length, 3);
    for (const { id } of PRODUCTION_SHELLS) {
      assert.ok(result.shells[id], `expected shell entry ${id}`);
      assert.equal(typeof result.shells[id].ok, 'boolean');
    }
  });

  it('skips shell checks outside production', () => {
    const result = probeProductionShells(false);
    assert.equal(result.ok, true);
    assert.equal(result.skipped, true);
  });
});
