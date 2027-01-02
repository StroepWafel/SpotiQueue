export const PILLS_LAYOUT_KEY = 'spotiqueue-display-pills'
export const COLUMNS_LAYOUT_KEY = 'spotiqueue-display-columns'
export const QR_SIZE_KEY = 'spotiqueue-display-qr-size' // legacy migrate
export const MIN_PILL = 8 // vh, QR square min (pill hugs this)
export const MAX_PILL = 55 // vh absolute ceiling so Up Next still has room
export const DEFAULT_PILL = 14
export const QR_TEXT_MIN_PX = 148 // room for “Queue a song” + URL
export const QR_PILL_CHROME_PX = 40 // pill padding + gap around the QR plate
export const MIN_QUEUE_COL = 22
export const MAX_QUEUE_COL = 58

/** Largest QR plate (incl. white padding) that still leaves text room in the pill. */
export function maxQrPlatePx(pillWidth) {
  if (!pillWidth || pillWidth <= 0) return Infinity
  return Math.max(56, pillWidth - QR_TEXT_MIN_PX - QR_PILL_CHROME_PX)
}

/** Max QR size in vh from column width (and absolute ceiling). */
export function maxQrSizeVh(pillWidth) {
  if (typeof window === 'undefined' || !window.innerHeight) return MAX_PILL
  const maxPlate = maxQrPlatePx(pillWidth)
  if (!Number.isFinite(maxPlate)) return MAX_PILL
  return Math.min(MAX_PILL, Math.max(MIN_PILL, (maxPlate / window.innerHeight) * 100))
}

export function loadPillsLayout() {
  try {
    const raw = localStorage.getItem(PILLS_LAYOUT_KEY)
    if (raw) {
      const parsed = JSON.parse(raw)
      const primary = parsed.primary === 'queue' ? 'queue' : 'qr'
      // Migrate older values; width clamp applied at render/resize time
      let size = Number(parsed.size) || DEFAULT_PILL
      size = Math.min(MAX_PILL, Math.max(MIN_PILL, size))
      return { primary, size }
    }
    const legacy = localStorage.getItem(QR_SIZE_KEY)
    if (legacy) {
      let size = parseInt(legacy, 10) || DEFAULT_PILL
      size = Math.min(MAX_PILL, Math.max(MIN_PILL, size))
      return { primary: 'qr', size }
    }
  } catch {}
  return { primary: 'qr', size: DEFAULT_PILL }
}

export function savePillsLayout(layout) {
  try {
    localStorage.setItem(PILLS_LAYOUT_KEY, JSON.stringify(layout))
  } catch {}
}

export function loadColumnsLayout() {
  try {
    const raw = localStorage.getItem(COLUMNS_LAYOUT_KEY)
    if (raw) {
      const parsed = JSON.parse(raw)
      const queueSide = parsed.queueSide === 'left' ? 'left' : 'right'
      const queueWidth = Math.min(MAX_QUEUE_COL, Math.max(MIN_QUEUE_COL, Number(parsed.queueWidth) || 42))
      return { queueSide, queueWidth }
    }
  } catch {}
  return { queueSide: 'right', queueWidth: 42 }
}

export function saveColumnsLayout(layout) {
  try {
    localStorage.setItem(COLUMNS_LAYOUT_KEY, JSON.stringify(layout))
  } catch {}
}

export function clampLyricsDelaySeconds(value) {
  const raw = typeof value === 'number' ? value : parseFloat(value)
  if (!Number.isFinite(raw)) return 0
  const ticks = Math.max(-12, Math.min(12, Math.round(raw / 0.2)))
  return Number((ticks * 0.2).toFixed(1))
}

export function computeLyricLineIndex(lines, currentMs) {
  if (!lines?.length) return -1
  const t = Math.max(0, currentMs)
  const firstStartMs = lines[0].startTimeMs
  if (firstStartMs != null && t < firstStartMs) return -1

  let idx = -1
  for (let i = lines.length - 1; i >= 0; i--) {
    const lineStartMs = lines[i].startTimeMs
    if (lineStartMs == null) continue
    if (t >= lineStartMs) {
      idx = i
      break
    }
  }
  return idx
}

export function formatDuration(ms) {
  if (!ms || !Number.isFinite(ms)) return '0:00'
  return `${Math.floor(ms / 60000)}:${String(Math.floor((ms % 60000) / 1000)).padStart(2, '0')}`
}

/** QR codes need an absolute link, even when the host saved a relative path. */
export function absoluteQueueUrl(queueUrl, fallbackPath, origin = window.location.origin) {
  try {
    return new URL(queueUrl || fallbackPath, origin).href
  } catch {
    return new URL(fallbackPath, origin).href
  }
}
