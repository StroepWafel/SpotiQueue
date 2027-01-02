const { describe, it } = require('node:test');
const assert = require('node:assert/strict');
const { loadEsm } = require('./helpers/esm');
let wrapCanvasText;
require('node:test').before(async () => {
  ({ wrapCanvasText } = await loadEsm('shared/canvasTextWrap.js'));
});

describe('wrapCanvasText', () => {
  it('wraps by character when width exceeded', () => {
    const ctx = {
      measureText(s) {
        return { width: s.length * 8 };
      }
    };
    const lines = wrapCanvasText(ctx, 'abcdefghij', 40);
    assert.deepEqual(lines, ['abcde', 'fghij']);
  });

  it('returns one line when it fits', () => {
    const ctx = {
      measureText(s) {
        return { width: s.length * 2 };
      }
    };
    assert.deepEqual(wrapCanvasText(ctx, 'short', 100), ['short']);
  });
});
