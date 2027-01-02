/** Product-wide calendar dates: DD/MM/YYYY (en-AU). */
export const DISPLAY_DATE_LOCALE = 'en-AU'

export function parseDisplayDate(value) {
  if (value == null || value === '') return null
  if (value instanceof Date) {
    return Number.isFinite(value.getTime()) ? value : null
  }
  const d = new Date(value)
  return Number.isFinite(d.getTime()) ? d : null
}

/**
 * @param {Date | string | number | null | undefined} value
 * @param {{ fallback?: string }} [options]
 */
export function formatDisplayDate(value, options = {}) {
  const { fallback = 'None' } = options
  const d = parseDisplayDate(value)
  if (!d) return fallback
  return d.toLocaleDateString(DISPLAY_DATE_LOCALE, {
    day: '2-digit',
    month: '2-digit',
    year: 'numeric'
  })
}

/**
 * @param {Date | string | number | null | undefined} value
 * @param {{ fallback?: string, includeSeconds?: boolean }} [options]
 */
export function formatDisplayDateTime(value, options = {}) {
  const { fallback = 'None', includeSeconds = false } = options
  const d = parseDisplayDate(value)
  if (!d) return fallback
  return d.toLocaleString(DISPLAY_DATE_LOCALE, {
    day: '2-digit',
    month: '2-digit',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
    ...(includeSeconds ? { second: '2-digit' } : {})
  })
}

/** Unix epoch seconds (admin device timestamps). */
export function formatDisplayDateTimeFromUnixSeconds(seconds, options = {}) {
  if (seconds == null || seconds === '') {
    return options.fallback ?? 'None'
  }
  const n = Number(seconds)
  if (!Number.isFinite(n)) return options.fallback ?? 'None'
  return formatDisplayDateTime(n * 1000, options)
}

/** Chart axis: time only for intraday ranges. */
export function formatDisplayTime(value, options = {}) {
  const { fallback = '' } = options
  const d = parseDisplayDate(value)
  if (!d) return fallback
  return d.toLocaleTimeString(DISPLAY_DATE_LOCALE, {
    hour: 'numeric',
    minute: '2-digit'
  })
}
