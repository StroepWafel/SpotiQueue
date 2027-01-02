const { test } = require('node:test');
const assert = require('node:assert/strict');
const { applyViewerPersonalization } = require('../utils/localQueue');

test('applyViewerPersonalization sets is_mine per viewer without mutating cache', () => {
  const base = {
    queue: [
      {
        id: 't1',
        source: 'spotiqueue',
        queue_item_id: 'item-a',
        fingerprint_id: 'fp-a',
        is_mine: false
      },
      {
        id: 't2',
        source: 'spotiqueue',
        queue_item_id: 'item-b',
        fingerprint_id: 'fp-b',
        is_mine: false
      }
    ]
  };

  const forA = applyViewerPersonalization(base, 'fp-a', false);
  assert.equal(forA.queue[0].is_mine, true);
  assert.equal(forA.queue[1].is_mine, false);
  assert.equal('fingerprint_id' in forA.queue[0], false);

  const forB = applyViewerPersonalization(base, 'fp-b', false);
  assert.equal(forB.queue[0].is_mine, false);
  assert.equal(forB.queue[1].is_mine, true);

  assert.equal(base.queue[0].is_mine, false);
});

test('applyViewerPersonalization keeps fingerprint_id for public API callers', () => {
  const base = {
    queue: [
      {
        id: 't1',
        source: 'spotiqueue',
        queue_item_id: 'item-a',
        fingerprint_id: 'fp-a',
        is_mine: false
      }
    ]
  };
  const out = applyViewerPersonalization(base, 'fp-a', true);
  assert.equal(out.queue[0].fingerprint_id, 'fp-a');
  assert.equal(out.queue[0].is_mine, true);
});

test('applyViewerPersonalization hides guest identity from guests', () => {
  const base = { queue: [{ id: 't1', source: 'spotiqueue', queue_item_id: 'a', fingerprint_id: 'fp', guest_label: 'Sam', display_id: 'fp' }] };
  const [row] = applyViewerPersonalization(base, 'other', false).queue;
  assert.equal(row.guest_label, undefined);
  assert.equal(row.display_id, undefined);
  assert.equal(row.fingerprint_id, undefined);
});
