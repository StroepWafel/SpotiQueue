const CHAR_WIDTH = 6
const GAP = 12

/**
 * Pick up to `max` axis labels that fit side by side inside `width`.
 * Returns a Map of index to the left edge of that label.
 */
export function layoutAxisLabels(labels, xAt, width, max = 8) {
  const placed = new Map()
  if (!labels.length) return placed
  const labelWidth = Math.max(...labels.map((l) => String(l).length)) * CHAR_WIDTH
  const count = Math.max(1, Math.min(max, Math.floor((width + GAP) / (labelWidth + GAP))))
  const every = Math.ceil(labels.length / count)
  let right = -Infinity
  for (let i = 0; i < labels.length; i += every) {
    const left = Math.min(Math.max(0, xAt(i) - labelWidth / 2), Math.max(0, width - labelWidth))
    if (left < right + GAP) continue
    placed.set(i, left)
    right = left + labelWidth
  }
  return placed
}
