const { describe, it } = require('node:test');
const assert = require('node:assert/strict');
const {
  validateCustomThemes,
  parseCustomThemes,
  validateActiveTheme,
  resolveActiveThemeColors,
  DEFAULT_THEMES,
  THEME_COLOR_KEYS
} = require('../utils/queueTheme');

const FULL_LIGHT = Object.fromEntries(THEME_COLOR_KEYS.map((k) => [k, '#f6f8f7']));
const FULL_DARK = Object.fromEntries(THEME_COLOR_KEYS.map((k) => [k, '#0a100d']));

describe('validateCustomThemes', () => {
  it('accepts an empty value as no custom themes', () => {
    assert.deepEqual(validateCustomThemes(null), { ok: true, themes: null });
    assert.deepEqual(validateCustomThemes(''), { ok: true, themes: null });
  });

  it('accepts a valid custom theme list', () => {
    const raw = JSON.stringify([
      { id: 'my-theme', name: 'My Theme', colors: { light: FULL_LIGHT, dark: FULL_DARK } }
    ]);
    const result = validateCustomThemes(raw);
    assert.equal(result.ok, true);
    assert.equal(result.themes.length, 1);
    assert.equal(result.themes[0].id, 'my-theme');
    assert.equal(result.themes[0].name, 'My Theme');
  });

  it('accepts partial mode colours', () => {
    const result = validateCustomThemes(
      JSON.stringify([{ id: 'a', name: 'A', colors: { dark: { primary: '#1db954' } } }])
    );
    assert.equal(result.ok, true);
    assert.deepEqual(result.themes[0].colors, { dark: { primary: '#1db954' } });
  });

  it('trims names and rejects empty names', () => {
    const ok = validateCustomThemes(JSON.stringify([{ id: 'a', name: '  Padded  ' }]));
    assert.equal(ok.themes[0].name, 'Padded');
    const bad = validateCustomThemes(JSON.stringify([{ id: 'a', name: '   ' }]));
    assert.equal(bad.ok, false);
    assert.equal(bad.code, 'custom_themes_invalid');
  });

  it('rejects names over 40 characters', () => {
    const bad = validateCustomThemes(JSON.stringify([{ id: 'a', name: 'x'.repeat(41) }]));
    assert.equal(bad.ok, false);
  });

  it('rejects malformed JSON and non-arrays', () => {
    assert.equal(validateCustomThemes('[{"id":').ok, false);
    assert.equal(validateCustomThemes('{"id":"a"}').ok, false);
    assert.equal(validateCustomThemes('"theme"').ok, false);
  });

  it('rejects bad ids, duplicates, and reserved ids', () => {
    assert.equal(validateCustomThemes(JSON.stringify([{ id: 'A B', name: 'x' }])).ok, false);
    assert.equal(validateCustomThemes(JSON.stringify([{ id: '', name: 'x' }])).ok, false);
    assert.equal(
      validateCustomThemes(
        JSON.stringify([
          { id: 'dup', name: 'One' },
          { id: 'dup', name: 'Two' }
        ])
      ).ok,
      false
    );
    assert.equal(
      validateCustomThemes(JSON.stringify([{ id: 'spotiqueue', name: 'x' }])).ok,
      false
    );
  });

  it('rejects bad colours inside a theme', () => {
    const bad = validateCustomThemes(
      JSON.stringify([{ id: 'a', name: 'A', colors: { dark: { background: 'red' } } }])
    );
    assert.equal(bad.ok, false);
    assert.equal(bad.code, 'custom_themes_invalid');
    const unknownKey = validateCustomThemes(
      JSON.stringify([{ id: 'a', name: 'A', colors: { evil: { background: '#000000' } } }])
    );
    assert.equal(unknownKey.ok, false);
  });

  it('caps the custom theme count', () => {
    const many = Array.from({ length: 21 }, (_, i) => ({ id: `t${i}`, name: `T ${i}` }));
    const result = validateCustomThemes(JSON.stringify(many));
    assert.equal(result.ok, false);
    assert.equal(result.code, 'custom_themes_invalid');
  });
});

describe('validateActiveTheme', () => {
  it('accepts empty as no selection', () => {
    assert.deepEqual(validateActiveTheme(null), { ok: true, value: null });
    assert.deepEqual(validateActiveTheme(''), { ok: true, value: null });
  });

  it('accepts ids with lowercase letters, numbers, and dashes', () => {
    assert.equal(validateActiveTheme('spotiqueue').value, 'spotiqueue');
    assert.equal(validateActiveTheme('my-theme-2').value, 'my-theme-2');
  });

  it('rejects junk', () => {
    for (const bad of ['A B', 'hello_world', 'x'.repeat(65), 'AB']) {
      assert.equal(validateActiveTheme(bad).ok, false, `should reject ${bad}`);
    }
  });
});

describe('resolveActiveThemeColors', () => {
  it('returns null without a selection', () => {
    assert.equal(resolveActiveThemeColors(null, []), null);
    assert.equal(resolveActiveThemeColors('', []), null);
  });

  it('resolves built-in themes', () => {
    const colors = resolveActiveThemeColors('ocean', []);
    assert.deepEqual(colors, DEFAULT_THEMES.ocean.colors);
  });

  it('resolves a custom theme and fills missing colours from SpotiQueue defaults', () => {
    const customs = [{ id: 'mine', name: 'Mine', colors: { dark: { primary: '#111111' } } }];
    const colors = resolveActiveThemeColors('mine', customs);
    assert.equal(colors.dark.primary, '#111111');
    assert.equal(colors.dark.background, DEFAULT_THEMES.spotiqueue.colors.dark.background);
    assert.deepEqual(colors.light, DEFAULT_THEMES.spotiqueue.colors.light);
  });

  it('returns null for unknown or deleted ids', () => {
    assert.equal(resolveActiveThemeColors('gone', []), null);
    assert.equal(resolveActiveThemeColors('spotiqueue', null), null, 'SpotiQueue keeps the product tokens');
  });
});

describe('parseCustomThemes', () => {
  it('returns null for absent or invalid values', () => {
    assert.equal(parseCustomThemes(null), null);
    assert.equal(parseCustomThemes('nope'), null);
    assert.equal(parseCustomThemes('{}'), null);
  });

  it('returns parsed themes when valid', () => {
    assert.deepEqual(parseCustomThemes(JSON.stringify([{ id: 'a', name: 'A' }])), [
      { id: 'a', name: 'A', colors: {} }
    ]);
  });
});
