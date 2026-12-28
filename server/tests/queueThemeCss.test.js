const { describe, it, before } = require('node:test');
const assert = require('node:assert/strict');
const { loadEsm } = require('./helpers/esm');
let buildQueueThemeCss, buildDisplayCss;
before(async () => {
  ({ buildQueueThemeCss, buildDisplayCss } = await loadEsm('client/src/lib/queueTheme.js'));
});

const SUNSET = {
  light: {
    background: '#fdf3ec',
    foreground: '#2a1711',
    card: '#ffffff',
    primary: '#ee6c2e',
    border: '#ead6c9',
    muted: '#8a6a58',
    accent: '#f7e2d3'
  },
  dark: {
    background: '#170d0b',
    foreground: '#faf3ee',
    card: '#221512',
    primary: '#ff8c42',
    border: '#3a231d',
    muted: '#c2a293',
    accent: '#2e1c17'
  }
};

describe('buildQueueThemeCss', () => {
  it('returns empty string for nothing to apply', () => {
    assert.equal(buildQueueThemeCss(null), '');
    assert.equal(buildQueueThemeCss({}), '');
  });

  it('emits per-mode token blocks', () => {
    const css = buildQueueThemeCss(SUNSET);
    assert.ok(css.includes('.light{--background:'));
    assert.ok(css.includes('.dark{--background:'));
    assert.ok(css.includes('--primary:'));
    assert.ok(css.includes('--ring:'), 'focus rings follow themed primary');
  });

  it('wraps bigscreen colours in hsl() (regression: raw triplets are invalid CSS)', () => {
    const css = buildQueueThemeCss(SUNSET);
    assert.ok(/\.dark \.bg-ink\{background-color:hsl\(/.test(css), 'dark bg wrapped');
    assert.ok(/\.light \.bg-ink\{background-color:hsl\(/.test(css), 'light bg wrapped');
    assert.ok(css.includes('color:hsl('), 'text colour wrapped');
    assert.ok(!/background-color:\d/.test(css), 'no raw triplet background-color');
    assert.ok(!/color:\d/.test(css), 'no raw triplet color');
  });

  it('scopes display rules per mode and keeps the QR plate white', () => {
    const css = buildQueueThemeCss(SUNSET);
    assert.ok(css.includes('.dark .bg-ink'));
    assert.ok(css.includes('.light .bg-ink'));
    assert.ok(!css.includes('.bg-ink .bg-white{'), 'plain bg-white untouched');
  });

  it('emits only the modes that exist', () => {
    const darkOnly = buildQueueThemeCss({ dark: SUNSET.dark });
    assert.ok(darkOnly.includes('.dark{'));
    assert.ok(!darkOnly.includes('.light{'));
    assert.ok(!darkOnly.includes('.light .bg-ink'));
  });
});

describe('buildDisplayCss', () => {
  it('always provides both modes with default palettes when no queue theme exists', () => {
    const css = buildDisplayCss(null);
    assert.ok(/.dark \.bg-ink\{background-color:hsl\(150 23% 5%\)/.test(css), 'default dark ink bg');
    assert.ok(
      css.includes('.display-pill{background-color:hsl(0 0% 100% / 0.04)'),
      'display pills stay neutral white-on-ink'
    );
    assert.ok(/.light \.bg-ink\{background-color:hsl\(150 12% 97%\)/.test(css), 'default paper light bg');
    assert.ok(/\.light \.bg-ink .text-white\{color:hsl\(/.test(css), 'light text colour');
  });

  it('overrides defaults with the active theme palettes per mode', () => {
    const css = buildDisplayCss(SUNSET);
    assert.ok(/\.dark \.bg-ink\{background-color:hsl\(10 35% 7%\)/.test(css), 'sunset dark bg used');
    assert.ok(/\.light \.bg-ink\{background-color:hsl\(/.test(css), 'light rules present');
  });

  it('applies the theme brand colour on the bigscreen only when a theme is active', () => {
    const css = buildDisplayCss(SUNSET);
    assert.ok(css.includes('.dark .bg-ink{--display-brand:255, 140, 66}'));
    assert.ok(css.includes('.light .bg-ink{--display-brand:238, 108, 46}'));
    for (const mode of ['.light', '.dark']) {
      assert.ok(css.includes(`${mode} .bg-ink .bg-brand{background-color:hsl(`));
      assert.ok(css.includes(`${mode} .bg-ink [class*="bg-brand/"]{background-color:hsl(`));
      assert.ok(css.includes(`${mode} .bg-ink .text-brand{color:hsl(`));
      assert.ok(css.includes(`${mode} .bg-ink [class*="hover:bg-brand-dark"]:hover{`));
    }
    assert.ok(!buildDisplayCss(null).includes('brand'), 'the default look keeps the brand green');
  });

  it('keeps both display rules hsl()-wrapped', () => {
    for (const css of [buildDisplayCss(null), buildDisplayCss(SUNSET)]) {
      assert.ok(!/background-color:\d/.test(css), 'no raw triplet background-color');
      assert.ok(!/color:\d/.test(css), 'no raw triplet color');
    }
  });
});
