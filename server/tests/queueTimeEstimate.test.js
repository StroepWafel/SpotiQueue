const { describe, it, before } = require('node:test');
const assert = require('node:assert/strict');
const { loadEsm } = require('./helpers/esm');

describe('queueTimeEstimate', () => {
  let est;
  before(async () => { est = await loadEsm('client/src/lib/queueTimeEstimate.js'); });
  const rows = [
    { source: 'spotiqueue', queue_item_id: 'a', duration_ms: 60000 },
    { source: 'spotiqueue', queue_item_id: 'b', duration_ms: 120000 },
    { source: 'spotify', id: 'c', duration_ms: 300000 }
  ];

  it('formats countdowns', () => {
    assert.equal(est.formatCountdownMs(61500), '1m 2s');
    assert.equal(est.formatCountdownMs(60000, { leadingMinus: true }), '-1m 0s');
    assert.equal(est.formatCountdownMs(0, { leadingMinus: true }), '0m 0s');
  });

  it('counts only SpotiQueue rows', () => {
    const map = est.buildTimeUntilByQueueItem(rows, null, null);
    assert.equal(map.get('a'), 0);
    assert.equal(map.get('b'), 60000);
    assert.equal(map.size, 2);
    assert.equal(est.computeTotalQueueWaitMs(rows, null, null), 180000);
    assert.equal(est.computeTotalQueueWaitMs([rows[2]], null, null), 0);
  });
});
