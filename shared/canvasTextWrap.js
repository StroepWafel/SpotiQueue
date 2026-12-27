/**
 * Character-wrap text for canvas draw when lines have no spaces (URLs).
 * @param {{ measureText: (s: string) => { width: number } }} ctx
 * @param {string} text
 * @param {number} maxWidth
 */
export function wrapCanvasText(ctx, text, maxWidth) {
  if (!text) return []
  const lines = []
  let line = ''
  for (const ch of text) {
    const next = line + ch
    if (line.length > 0 && ctx.measureText(next).width > maxWidth) {
      lines.push(line)
      line = ch
    } else {
      line = next
    }
  }
  if (line) lines.push(line)
  return lines
}

/**
 * @param {{ font: string, measureText: (s: string) => { width: number } }} ctx
 */
export function pickMonospaceFontSizeForWrappedUrl(ctx, url, maxWidth, maxLines = 6) {
  for (const size of [14, 12, 11, 10, 9]) {
    ctx.font = `${size}px monospace`
    const lines = wrapCanvasText(ctx, url, maxWidth)
    if (lines.length <= maxLines) return { size, lines }
  }
  ctx.font = '9px monospace'
  return { size: 9, lines: wrapCanvasText(ctx, url, maxWidth).slice(0, maxLines) }
}
