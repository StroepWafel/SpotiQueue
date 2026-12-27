/** Pure HSV <-> hex helpers for the in-app colour picker. */

function clamp01(n) {
  return Math.max(0, Math.min(1, n))
}

export function hexToHsv(hex) {
  const value = String(hex || '#000000').replace('#', '')
  const r = parseInt(value.slice(0, 2), 16) / 255
  const g = parseInt(value.slice(2, 4), 16) / 255
  const b = parseInt(value.slice(4, 6), 16) / 255
  const max = Math.max(r, g, b)
  const min = Math.min(r, g, b)
  const d = max - min
  let h = 0
  if (d !== 0) {
    if (max === r) h = ((g - b) / d) % 6
    else if (max === g) h = (b - r) / d + 2
    else h = (r - g) / d + 4
    h *= 60
    if (h < 0) h += 360
  }
  return { h, s: max === 0 ? 0 : d / max, v: max }
}

/** Greys and white have s=0 in hex; UI should keep the last chosen hue for the pad/slider. */
export function withPreservedHue(parsed, hueWhenAchromatic) {
  if (parsed.s <= 0) {
    return { ...parsed, h: hueWhenAchromatic }
  }
  return parsed
}

export function hsvToHex({ h, s, v }) {
  const hh = ((h % 360) + 360) % 360
  const c = clamp01(v) * clamp01(s)
  const x = c * (1 - Math.abs(((hh / 60) % 2) - 1))
  const m = clamp01(v) - c
  let rgb
  if (hh < 60) rgb = [c, x, 0]
  else if (hh < 120) rgb = [x, c, 0]
  else if (hh < 180) rgb = [0, c, x]
  else if (hh < 240) rgb = [0, x, c]
  else if (hh < 300) rgb = [x, 0, c]
  else rgb = [c, 0, x]
  const toHex = (n) => Math.round((n + m) * 255).toString(16).padStart(2, '0')
  return `#${toHex(rgb[0])}${toHex(rgb[1])}${toHex(rgb[2])}`
}
