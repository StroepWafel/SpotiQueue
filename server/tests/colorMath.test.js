const { describe, it, before } = require('node:test');
const assert = require('node:assert/strict');
const { loadEsm } = require('./helpers/esm');
let hexToHsv, hsvToHex, withPreservedHue;
before(async () => {
  ({ hexToHsv, hsvToHex, withPreservedHue } = await loadEsm('admin/src/lib/colorMath.js'));
});

describe('hexToHsv / hsvToHex', () => {
  it('round-trips hex through hsv', () => {
    for (const hex of ['#1db954', '#0a100d', '#ff8c42', '#38bdf8', '#ffffff', '#000000']) {
      assert.equal(hsvToHex(hexToHsv(hex)), hex, `round trip ${hex}`);
    }
  });

  it('maps primary colours', () => {
    assert.equal(hsvToHex({ h: 0, s: 1, v: 1 }), '#ff0000');
    assert.equal(hsvToHex({ h: 120, s: 1, v: 1 }), '#00ff00');
    assert.equal(hsvToHex({ h: 240, s: 1, v: 1 }), '#0000ff');
  });

  it('computes hsv for known hex values', () => {
    const { h, s, v } = hexToHsv('#ff0000');
    assert.equal(h, 0);
    assert.equal(s, 1);
    assert.equal(v, 1);
    const white = hexToHsv('#ffffff');
    assert.equal(white.s, 0);
    assert.equal(white.v, 1);
    const black = hexToHsv('#000000');
    assert.equal(black.v, 0);
  });

  it('normalizes out-of-range hue', () => {
    assert.equal(hsvToHex({ h: 480, s: 1, v: 1 }), '#00ff00');
    assert.equal(hsvToHex({ h: -120, s: 1, v: 1 }), '#0000ff');
  });

  it('withPreservedHue keeps slider hue on greys', () => {
    const white = hexToHsv('#ffffff');
    const merged = withPreservedHue(white, 152);
    assert.equal(merged.s, 0);
    assert.equal(merged.h, 152);
  });
});
