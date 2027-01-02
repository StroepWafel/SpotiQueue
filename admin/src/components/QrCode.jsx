import { useState, useEffect, useRef } from 'react'
import axios from '@/lib/api'
import { QRCodeSVG } from 'qrcode.react'
import { Card, CardContent } from './ui/card'
import { Button } from './ui/button'
import { Input } from './ui/input'
import { Download, ImageIcon } from 'lucide-react'
import { pickMonospaceFontSizeForWrappedUrl } from '@shared/canvasTextWrap.js'
import { copyText, selectForManualCopy } from '@shared/clipboard.js'
import {
  DOWNLOAD_QR_PX,
  createQueueQrCanvas,
  triggerCanvasPngDownload,
} from '@/lib/queueQrExport'

/** Keep in sync with server MAX_QUEUE_URL_LENGTH (server/utils/configValidation.js). */
const MAX_QUEUE_URL_LENGTH = 512

const SHARE_QR_SIZE = 200
const SHARE_PADDING = 32
const SHARE_INNER_WIDTH = SHARE_QR_SIZE + SHARE_PADDING * 2
const SHARE_URL_FONT =
  'ui-monospace, SFMono-Regular, Menlo, Consolas, monospace'

function QrCode({ onUrlChange }) {
  const [url, setUrl] = useState('')
  const [loading, setLoading] = useState(true)
  const [customUrl, setCustomUrl] = useState('')
  const [copyStatus, setCopyStatus] = useState('idle')
  const [manualCopy, setManualCopy] = useState(0)
  const urlInputRef = useRef(null)
  const copyTimerRef = useRef(null)

  useEffect(() => () => clearTimeout(copyTimerRef.current), [])
  useEffect(() => {
    if (manualCopy) selectForManualCopy(urlInputRef.current)
  }, [manualCopy])
  const [saving, setSaving] = useState(false)
  const [message, setMessage] = useState(null)
  const [downloadBusy, setDownloadBusy] = useState(null)

  useEffect(() => {
    axios.get('/api/admin/client-url')
      .then(res => {
        setUrl(res.data.url || '')
        setCustomUrl(res.data.url || '')
      })
      .catch(() => setUrl(''))
      .finally(() => setLoading(false))
  }, [])

  const displayUrl = customUrl.trim() || url
  const tooLong = customUrl.trim().length > MAX_QUEUE_URL_LENGTH
  const handleCopy = async () => {
    if (!displayUrl || tooLong) return
    clearTimeout(copyTimerRef.current)
    if (await copyText(displayUrl)) {
      setCopyStatus('copied')
      copyTimerRef.current = setTimeout(() => setCopyStatus('idle'), 2000)
      return
    }
    setCustomUrl(displayUrl)
    setCopyStatus('failed')
    setManualCopy((n) => n + 1)
  }

  const handleSave = async () => {
    const next = customUrl.trim()
    if (next.length > MAX_QUEUE_URL_LENGTH) {
      setMessage(`URL must be at most ${MAX_QUEUE_URL_LENGTH} characters.`)
      return
    }
    setSaving(true)
    setMessage(null)
    try {
      await axios.put('/api/config', { queue_url: next })
      const { data } = await axios.get('/api/admin/client-url')
      const resolved = data.url || ''
      setUrl(resolved)
      setCustomUrl(resolved)
      onUrlChange?.(resolved)
      setMessage(next ? 'Queue URL saved.' : 'Override cleared. Using the default queue URL.')
      setTimeout(() => setMessage(null), 3000)
    } catch (err) {
      setMessage(err.response?.data?.error || 'Failed to save queue URL')
    } finally {
      setSaving(false)
    }
  }

  const handleDownloadQR = async () => {
    if (!displayUrl || tooLong || downloadBusy) return
    setDownloadBusy('qr')
    try {
      const canvas = await createQueueQrCanvas(displayUrl, DOWNLOAD_QR_PX)
      triggerCanvasPngDownload(canvas, 'queue-qr-code.png')
    } catch {
      setMessage('Could not generate QR image. Try again.')
    } finally {
      setDownloadBusy(null)
    }
  }

  const handleDownloadShareableImage = async () => {
    if (!displayUrl || tooLong || downloadBusy) return
    setDownloadBusy('share')
    const urlMaxWidth = SHARE_INNER_WIDTH - 24
    const measureCtx = document.createElement('canvas').getContext('2d')
    const { size: urlFontSize, lines: urlLines } = pickMonospaceFontSizeForWrappedUrl(
      measureCtx,
      displayUrl,
      urlMaxWidth
    )
    const titleGap = 20
    const urlLineHeight = Math.round(urlFontSize * 1.45)
    const urlBlockHeight = urlLines.length * urlLineHeight + 12
    const textHeight = 36 + titleGap + urlBlockHeight + 16
    try {
      const qrCanvas = await createQueueQrCanvas(displayUrl, SHARE_QR_SIZE)
      const canvas = document.createElement('canvas')
      canvas.width = SHARE_INNER_WIDTH
      canvas.height = SHARE_QR_SIZE + SHARE_PADDING * 2 + textHeight
      const ctx = canvas.getContext('2d')
      ctx.fillStyle = '#ffffff'
      ctx.fillRect(0, 0, canvas.width, canvas.height)
      ctx.drawImage(qrCanvas, SHARE_PADDING, SHARE_PADDING, SHARE_QR_SIZE, SHARE_QR_SIZE)
      ctx.fillStyle = '#1a1a1a'
      ctx.font = 'bold 18px system-ui, sans-serif'
      ctx.textAlign = 'center'
      ctx.textBaseline = 'top'
      const titleY = SHARE_QR_SIZE + SHARE_PADDING + 8
      ctx.fillText('Scan to queue music', canvas.width / 2, titleY)
      ctx.fillStyle = '#666'
      ctx.font = `${urlFontSize}px ${SHARE_URL_FONT}`
      let urlY = titleY + 36 + titleGap
      for (const line of urlLines) {
        ctx.fillText(line, canvas.width / 2, urlY)
        urlY += urlLineHeight
      }
      triggerCanvasPngDownload(canvas, 'queue-scan-me.png')
    } catch {
      setMessage('Could not generate shareable image. Try again.')
    } finally {
      setDownloadBusy(null)
    }
  }

  if (loading) {
    return (
      <div className="panel-enter w-full">
        <Card>
          <CardContent className="py-12 text-center text-muted-foreground">Loading...</CardContent>
        </Card>
      </div>
    )
  }

  return (
    <div className="panel-enter w-full space-y-6">
      <Card>
        <CardContent className="pt-6">
          <h2 className="mb-4 text-lg font-semibold">Queue URL QR Code</h2>
          <p className="mb-4 text-sm text-muted-foreground">
            Generate a QR code for guests to scan and open the queue.
          </p>

          <div className="flex flex-col sm:flex-row gap-6 items-start">
            {displayUrl && !tooLong && (
              <div className="flex flex-col items-center gap-3 shrink-0">
                <div className="bg-white p-4 rounded-xl">
                  <QRCodeSVG value={displayUrl} size={200} level="M" />
                </div>
                <span className="text-xs text-muted-foreground">Scan to open queue</span>
                <div className="flex flex-wrap gap-2">
                  <Button
                    variant="outline"
                    size="sm"
                    onClick={handleDownloadQR}
                    disabled={!!downloadBusy}
                  >
                    <Download className="h-4 w-4 mr-1" />
                    {downloadBusy === 'qr' ? 'Preparing…' : 'Download QR'}
                  </Button>
                  <Button
                    variant="outline"
                    size="sm"
                    onClick={handleDownloadShareableImage}
                    disabled={!!downloadBusy}
                  >
                    <ImageIcon className="h-4 w-4 mr-1" />
                    {downloadBusy === 'share' ? 'Preparing…' : 'Shareable image'}
                  </Button>
                </div>
                <p className="text-xs text-muted-foreground text-center max-w-[240px]">
                  Download QR saves a {DOWNLOAD_QR_PX}×{DOWNLOAD_QR_PX} PNG for print and signage.
                </p>
              </div>
            )}

            <div className="w-full flex-1 min-w-0 space-y-4">
              <div>
                <label htmlFor="qr-url" className="block text-sm font-medium mb-1">Queue URL</label>
                <div className="flex flex-col gap-2 sm:flex-row sm:items-center">
                  <Input
                    ref={urlInputRef}
                    id="qr-url"
                    value={customUrl}
                    onChange={(e) => {
                      setCustomUrl(e.target.value.slice(0, MAX_QUEUE_URL_LENGTH + 1))
                      clearTimeout(copyTimerRef.current)
                      setCopyStatus('idle')
                    }}
                    placeholder="https://your-queue.com"
                    maxLength={MAX_QUEUE_URL_LENGTH + 1}
                    className="font-mono text-sm w-full"
                  />
                  <Button variant="outline" size="sm" onClick={handleCopy} disabled={!displayUrl || tooLong} className="h-11 shrink-0 sm:h-9">
                    {copyStatus === 'copied' ? 'Copied!' : 'Copy'}
                  </Button>
                </div>
                <p role="status" className={copyStatus === 'failed' ? 'mt-2 text-xs text-foreground' : 'sr-only'}>
                  {copyStatus === 'copied'
                    ? 'Queue URL copied.'
                    : copyStatus === 'failed'
                      ? 'Could not copy automatically. The URL is selected so you can copy it yourself.'
                      : ''}
                </p>
                <p className="text-xs text-muted-foreground mt-1">
                  Override if the QR should use a different URL ({customUrl.trim().length}/{MAX_QUEUE_URL_LENGTH}).
                </p>
                {tooLong && (
                  <p className="mt-1 text-xs text-destructive">
                    Too long for a reliable QR code. Shorten to {MAX_QUEUE_URL_LENGTH} characters or fewer.
                  </p>
                )}
                <div className="mt-3">
                  <Button type="button" size="sm" onClick={handleSave} disabled={saving || tooLong}>
                    {saving ? 'Saving…' : 'Save URL'}
                  </Button>
                </div>
                {message && (
                  <p role="status" className="mt-2 text-xs text-muted-foreground">{message}</p>
                )}
              </div>
            </div>
          </div>
        </CardContent>
      </Card>
    </div>
  )
}

export default QrCode
