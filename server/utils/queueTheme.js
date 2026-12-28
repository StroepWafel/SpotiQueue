/**
 * Per-queue themes.
 * Built-in themes are shared constants; custom themes live in
 * instance_config.custom_themes as JSON. instance_config.active_theme names the
 * selected theme (a built-in id or a custom id). The public payload resolves the
 * active theme to `{ light, dark }` hex maps; the guest client converts them to HSL
 * triplets when injecting the :root override. The default SpotiQueue theme resolves
 * to null so guests keep the product tokens.
 */

const THEME_COLOR_KEYS = Object.freeze([
  'background',
  'foreground',
  'card',
  'primary',
  'border',
  'muted',
  'accent'
]);

const THEME_MODE_KEYS = Object.freeze(['light', 'dark']);

const THEME_COLOR_KEY_SET = new Set(THEME_COLOR_KEYS);
const THEME_MODE_KEY_SET = new Set(THEME_MODE_KEYS);
const HEX_COLOR_RE = /^#[0-9a-f]{6}$/i;
const THEME_ID_RE = /^[a-z0-9-]{1,64}$/;
const MAX_CUSTOM_THEMES = 20;
const MAX_THEME_NAME_LENGTH = 40;

/** Built-in themes: stable ids shared with the admin app. */
const DEFAULT_THEMES = Object.freeze({
  spotiqueue: {
    id: 'spotiqueue',
    name: 'SpotiQueue',
    colors: {
      light: {
        background: '#f6f8f7',
        foreground: '#0c120f',
        card: '#ffffff',
        primary: '#1db954',
        border: '#d8dfdb',
        muted: '#5e6e66',
        accent: '#e2e9e6'
      },
      dark: {
        background: '#0a100d',
        foreground: '#f4f6f5',
        card: '#0f1512',
        primary: '#1db954',
        border: '#242e29',
        muted: '#96a69e',
        accent: '#1f2924'
      }
    }
  },
  sunset: {
    id: 'sunset',
    name: 'Sunset',
    colors: {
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
    }
  },
  ocean: {
    id: 'ocean',
    name: 'Ocean',
    colors: {
      light: {
        background: '#eef6fb',
        foreground: '#0c2233',
        card: '#ffffff',
        primary: '#0284c7',
        border: '#cfe2f0',
        muted: '#5d7f99',
        accent: '#dcebf5'
      },
      dark: {
        background: '#08121d',
        foreground: '#eef6fd',
        card: '#0e1c2b',
        primary: '#38bdf8',
        border: '#1d3a56',
        muted: '#9ab4c9',
        accent: '#15293d'
      }
    }
  },
  berry: {
    id: 'berry',
    name: 'Berry',
    colors: {
      light: {
        background: '#faf0f8',
        foreground: '#2b1026',
        card: '#ffffff',
        primary: '#c026d3',
        border: '#ecd4e7',
        muted: '#9a6f93',
        accent: '#f5ddf0'
      },
      dark: {
        background: '#120a11',
        foreground: '#faf0f8',
        card: '#1c0f19',
        primary: '#d946ef',
        border: '#392036',
        muted: '#c3a3bd',
        accent: '#281425'
      }
    }
  }
});

const DEFAULT_THEME_IDS = Object.freeze(Object.keys(DEFAULT_THEMES));

function validateColorMap(value) {
  if (!value || typeof value !== 'object' || Array.isArray(value)) {
    return { ok: false, error: 'Each theme mode must be a colour object.' };
  }
  for (const [key, color] of Object.entries(value)) {
    if (!THEME_COLOR_KEY_SET.has(key)) {
      return { ok: false, error: `Unknown theme colour key: ${String(key).slice(0, 40)}.` };
    }
    if (typeof color !== 'string' || !HEX_COLOR_RE.test(color)) {
      return { ok: false, error: `Theme colour "${key}" must be a #rrggbb hex value.` };
    }
  }
  return { ok: true };
}

function validateModes(value) {
  if (value == null) return { ok: true };
  if (typeof value !== 'object' || Array.isArray(value)) {
    return { ok: false, error: 'Theme colours must be a JSON object with light and dark modes.' };
  }
  for (const [mode, modeValue] of Object.entries(value)) {
    if (!THEME_MODE_KEY_SET.has(mode)) {
      return { ok: false, error: `Unknown theme mode: ${String(mode).slice(0, 40)}.` };
    }
    const modeCheck = validateColorMap(modeValue);
    if (!modeCheck.ok) return modeCheck;
  }
  return { ok: true };
}

/**
 * @param {string|null|undefined} raw
 * @returns {{ ok: true, themes: object[]|null } | { ok: false, error: string, code: string }}
 */
function validateCustomThemes(raw) {
  if (raw == null || String(raw).trim() === '') return { ok: true, themes: null };
  let parsed;
  try {
    parsed = JSON.parse(String(raw));
  } catch {
    return { ok: false, error: 'Custom themes must be valid JSON.', code: 'custom_themes_invalid' };
  }
  if (!Array.isArray(parsed)) {
    return { ok: false, error: 'Custom themes must be a JSON array.', code: 'custom_themes_invalid' };
  }
  if (parsed.length > MAX_CUSTOM_THEMES) {
    return {
      ok: false,
      error: `Maximum ${MAX_CUSTOM_THEMES} custom themes per queue.`,
      code: 'custom_themes_invalid'
    };
  }
  const seen = new Set();
  const themes = [];
  for (const entry of parsed) {
    if (!entry || typeof entry !== 'object' || Array.isArray(entry)) {
      return { ok: false, error: 'Each custom theme must be an object.', code: 'custom_themes_invalid' };
    }
    if (typeof entry.id !== 'string' || !THEME_ID_RE.test(entry.id)) {
      return { ok: false, error: 'Each custom theme needs a valid id.', code: 'custom_themes_invalid' };
    }
    if (DEFAULT_THEME_IDS.includes(entry.id) || seen.has(entry.id)) {
      return { ok: false, error: 'Duplicate or reserved theme id.', code: 'custom_themes_invalid' };
    }
    seen.add(entry.id);
    const name = typeof entry.name === 'string' ? entry.name.trim() : '';
    if (!name || name.length > MAX_THEME_NAME_LENGTH) {
      return {
        ok: false,
        error: `Theme names must be 1 to ${MAX_THEME_NAME_LENGTH} characters.`,
        code: 'custom_themes_invalid'
      };
    }
    const modesCheck = validateModes(entry.colors);
    if (!modesCheck.ok) {
      return { ok: false, error: modesCheck.error, code: 'custom_themes_invalid' };
    }
    themes.push({ id: entry.id, name, colors: entry.colors || {} });
  }
  return { ok: true, themes };
}

/** Parse stored custom themes; null when absent or invalid. */
function parseCustomThemes(raw) {
  const result = validateCustomThemes(raw);
  return result.ok ? result.themes : null;
}

/**
 * @param {string|null|undefined} raw
 * @returns {{ ok: true, value: string|null } | { ok: false, error: string, code: string }}
 */
function validateActiveTheme(raw) {
  if (raw == null || String(raw).trim() === '') return { ok: true, value: null };
  const value = String(raw).trim();
  if (!THEME_ID_RE.test(value)) {
    return { ok: false, error: 'Theme id must be lowercase letters, numbers, and dashes.', code: 'active_theme_invalid' };
  }
  return { ok: true, value };
}

/** Fill missing colours in a custom theme from the built-in SpotiQueue palette. */
function completeCustomColors(colors) {
  const base = DEFAULT_THEMES.spotiqueue.colors;
  const next = {};
  for (const mode of THEME_MODE_KEYS) {
    next[mode] = { ...base[mode], ...(colors?.[mode] || {}) };
  }
  return next;
}

/**
 * Resolve the active theme to `{ light, dark }` hex maps for the public payload.
 * @param {string|null|undefined} activeTheme
 * @param {object[]|null} customThemes parsed custom theme list
 * @returns {object|null} null when nothing should be applied
 */
function resolveActiveThemeColors(activeTheme, customThemes) {
  if (!activeTheme || activeTheme === 'spotiqueue') return null;
  const builtIn = DEFAULT_THEMES[activeTheme];
  if (builtIn) return builtIn.colors;
  const custom = (customThemes || []).find((t) => t.id === activeTheme);
  return custom ? completeCustomColors(custom.colors) : null;
}

module.exports = {
  THEME_COLOR_KEYS,
  THEME_MODE_KEYS,
  THEME_COLOR_KEY_SET,
  DEFAULT_THEMES,
  DEFAULT_THEME_IDS,
  MAX_CUSTOM_THEMES,
  validateCustomThemes,
  parseCustomThemes,
  validateActiveTheme,
  resolveActiveThemeColors
};
