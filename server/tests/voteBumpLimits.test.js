const { describe, it } = require('node:test');
const assert = require('node:assert/strict');
const {
  clampVoteBumpFirstThreshold,
  clampVoteBumpGrowth,
  formatVoteBumpGrowth,
  clampVoteBumpMaxSteps,
  validateVoteBumpConfigKey
} = require('../utils/voteBumpLimits');

describe('voteBumpLimits', () => {
  it('clamps first threshold to 1..1000', () => {
    assert.equal(clampVoteBumpFirstThreshold(0), 1);
    assert.equal(clampVoteBumpFirstThreshold(4), 4);
    assert.equal(clampVoteBumpFirstThreshold(5000), 1000);
  });

  it('clamps growth to 1.1..100 with one decimal', () => {
    assert.equal(formatVoteBumpGrowth(1), '1.1');
    assert.equal(formatVoteBumpGrowth(3.369999), '3.4');
    assert.equal(formatVoteBumpGrowth(150), '100.0');
  });

  it('clamps max steps to 1..10', () => {
    assert.equal(clampVoteBumpMaxSteps(0), 1);
    assert.equal(clampVoteBumpMaxSteps(3), 3);
    assert.equal(clampVoteBumpMaxSteps(50), 10);
  });

  it('rejects out-of-range config values', () => {
    assert.equal(validateVoteBumpConfigKey('vote_bump_first_threshold', '0').ok, false);
    assert.equal(validateVoteBumpConfigKey('vote_bump_growth', '100.1').ok, false);
    assert.equal(validateVoteBumpConfigKey('vote_bump_max_steps', '11').ok, false);
    assert.equal(validateVoteBumpConfigKey('vote_bump_max_steps', '1').ok, true);
  });
});
