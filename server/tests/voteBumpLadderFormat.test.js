const { describe, it } = require('node:test');
const assert = require('node:assert/strict');
const { loadEsm } = require('./helpers/esm');
let formatVoteBumpLadderVotes;
require('node:test').before(async () => {
  ({ formatVoteBumpLadderVotes } = await loadEsm('shared/voteBumpLadderFormat.js'));
});

function suffixLength(label) {
  return label.length - 1
}

describe('formatVoteBumpLadderVotes', () => {
  it('keeps values under 1000 as plain integers', () => {
    assert.equal(formatVoteBumpLadderVotes(3), '±3');
    assert.equal(formatVoteBumpLadderVotes(108), '±108');
    assert.equal(formatVoteBumpLadderVotes(999), '±999');
  });

  it('abbreviates thousands with up to 4 characters after ±', () => {
    assert.equal(formatVoteBumpLadderVotes(1174), '±1.2k');
    assert.equal(formatVoteBumpLadderVotes(3874), '±3.9k');
    assert.equal(formatVoteBumpLadderVotes(42192), '±42k');
    assert.equal(formatVoteBumpLadderVotes(139234), '±139k');
    assert.equal(formatVoteBumpLadderVotes(689000), '±689k');
  });

  it('uses millions and billions for large values', () => {
    assert.equal(formatVoteBumpLadderVotes(2274000), '±2.3M');
    assert.equal(formatVoteBumpLadderVotes(139234000), '±139M');
    assert.equal(formatVoteBumpLadderVotes(1500000000), '±1.5B');
    assert.equal(formatVoteBumpLadderVotes(2274000000000), '±2.3T');
  });

  it('keeps compact suffix length at most 4 characters after ±', () => {
    const samples = [3, 1174, 139234, 2274000, 1500000000, 999999999999];
    for (const n of samples) {
      const label = formatVoteBumpLadderVotes(n);
      assert.ok(label.startsWith('±'), label);
      assert.ok(suffixLength(label) <= 4, `${n} -> ${label}`);
    }
  });
});
