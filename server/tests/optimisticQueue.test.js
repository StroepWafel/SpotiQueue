const { describe, it } = require('node:test');
const assert = require('node:assert/strict');
const { loadEsm } = require('./helpers/esm');
let mergeQueueWithOptimistic;
require('node:test').before(async () => {
  ({ mergeQueueWithOptimistic } = await loadEsm('client/src/lib/optimisticQueue.js'));
});

describe('mergeQueueWithOptimistic pending removes', () => {
  const serverTracks = [
    { queue_item_id: 42, id: 't1', source: 'spotiqueue', name: 'A' },
    { queue_item_id: '99', id: 't2', source: 'spotiqueue', name: 'B' }
  ];

  it('hides rows whose queue_item_id is in pendingRemoveIds', () => {
    const merged = mergeQueueWithOptimistic(serverTracks, {
      pendingRemoveIds: new Set(['42', 99])
    });
    assert.equal(merged.length, 0);
  });

  it('keeps rows not marked for removal', () => {
    const merged = mergeQueueWithOptimistic(serverTracks, {
      pendingRemoveIds: new Set(['42'])
    });
    assert.equal(merged.length, 1);
    assert.equal(merged[0].queue_item_id, '99');
  });
});
