import QRCode from 'qrcode'

/** PNG download size (print / signage). */
export const DOWNLOAD_QR_PX = 1600

const QR_OPTIONS = {
  errorCorrectionLevel: 'M',
  margin: 4,
  color: { dark: '#000000', light: '#ffffff' },
}

/**
 * Pixel-aligned QR on canvas (no devicePixelRatio scaling or Path2D antialiasing).
 * @param {HTMLCanvasElement} canvas
 * @param {string} text
 * @param {number} size
 */
export async function drawQueueQrToCanvas(canvas, text, size) {
  await QRCode.toCanvas(canvas, text, { ...QR_OPTIONS, width: size })
}

/** @param {string} text @param {number} size */
export async function createQueueQrCanvas(text, size) {
  const canvas = document.createElement('canvas')
  await drawQueueQrToCanvas(canvas, text, size)
  return canvas
}

/** @param {HTMLCanvasElement} canvas @param {string} filename */
export function triggerCanvasPngDownload(canvas, filename) {
  const link = document.createElement('a')
  link.download = filename
  link.href = canvas.toDataURL('image/png')
  link.click()
}
