/** Built-in queue themes (light + dark CSS variables). */

const QUEUE_THEME_PRESETS = {
  default: {
    label: 'SpotiQueue',
    light: {
      '--queue-bg': 'oklch(0.98 0.01 260)',
      '--queue-fg': 'oklch(0.22 0.02 260)',
      '--queue-accent': 'oklch(0.55 0.18 145)',
      '--queue-card': 'oklch(1 0 0 / 0.85)',
      '--queue-muted': 'oklch(0.55 0.02 260)'
    },
    dark: {
      '--queue-bg': 'oklch(0.16 0.02 260)',
      '--queue-fg': 'oklch(0.95 0.01 260)',
      '--queue-accent': 'oklch(0.72 0.16 145)',
      '--queue-card': 'oklch(0.22 0.02 260 / 0.9)',
      '--queue-muted': 'oklch(0.65 0.02 260)'
    }
  },
  sunset: {
    label: 'Sunset',
    light: {
      '--queue-bg': 'oklch(0.97 0.03 45)',
      '--queue-fg': 'oklch(0.25 0.04 30)',
      '--queue-accent': 'oklch(0.62 0.2 35)',
      '--queue-card': 'oklch(1 0.02 50 / 0.88)',
      '--queue-muted': 'oklch(0.5 0.04 40)'
    },
    dark: {
      '--queue-bg': 'oklch(0.18 0.04 30)',
      '--queue-fg': 'oklch(0.96 0.02 50)',
      '--queue-accent': 'oklch(0.72 0.18 40)',
      '--queue-card': 'oklch(0.24 0.04 35 / 0.92)',
      '--queue-muted': 'oklch(0.68 0.03 45)'
    }
  },
  ocean: {
    label: 'Ocean',
    light: {
      '--queue-bg': 'oklch(0.97 0.02 230)',
      '--queue-fg': 'oklch(0.22 0.04 230)',
      '--queue-accent': 'oklch(0.55 0.14 230)',
      '--queue-card': 'oklch(1 0.01 230 / 0.88)',
      '--queue-muted': 'oklch(0.5 0.03 230)'
    },
    dark: {
      '--queue-bg': 'oklch(0.17 0.04 240)',
      '--queue-fg': 'oklch(0.95 0.02 230)',
      '--queue-accent': 'oklch(0.68 0.12 220)',
      '--queue-card': 'oklch(0.22 0.04 235 / 0.92)',
      '--queue-muted': 'oklch(0.65 0.03 230)'
    }
  },
  berry: {
    label: 'Berry',
    light: {
      '--queue-bg': 'oklch(0.97 0.03 320)',
      '--queue-fg': 'oklch(0.24 0.05 310)',
      '--queue-accent': 'oklch(0.52 0.2 320)',
      '--queue-card': 'oklch(1 0.02 320 / 0.88)',
      '--queue-muted': 'oklch(0.52 0.04 310)'
    },
    dark: {
      '--queue-bg': 'oklch(0.17 0.05 310)',
      '--queue-fg': 'oklch(0.96 0.02 320)',
      '--queue-accent': 'oklch(0.68 0.18 330)',
      '--queue-card': 'oklch(0.23 0.05 315 / 0.92)',
      '--queue-muted': 'oklch(0.68 0.04 320)'
    }
  }
};

function resolveQueueThemeVars(presetId, mode) {
  const preset = QUEUE_THEME_PRESETS[presetId] || QUEUE_THEME_PRESETS.default;
  const vars = preset[mode === 'dark' ? 'dark' : 'light'] || preset.light;
  return { presetId: QUEUE_THEME_PRESETS[presetId] ? presetId : 'default', label: preset.label, vars };
}

function listQueueThemePresets() {
  return Object.entries(QUEUE_THEME_PRESETS).map(([id, p]) => ({ id, label: p.label }));
}

module.exports = {
  QUEUE_THEME_PRESETS,
  resolveQueueThemeVars,
  listQueueThemePresets
};