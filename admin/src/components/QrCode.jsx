import { useState, useEffect, useRef } from 'react'
import axios from '@/lib/api'
import { QRCodeSVG, QRCodeCanvas } from 'qrcode.react'
import { Card, CardContent } from './ui/card'
import { Button } from './ui/button'
import { Input } from './ui/input'
import PageHeader from './PageHeader'
import { Download, ImageIcon } from 'lucide-react'
import { copyText, selectForManualCopy } from '@shared/clipboard.js'

function QrCode() {
  const [url, setUrl] = useState('')
  const [loading, setLoading] = useState(true)
  const [customUrl, setCustomUrl] = useState('')
  const [copyStatus, setCopyStatus] = useState('idle')
  const urlInputRef = useRef(null)
  const copyTimerRef = useRef(null)

  const [manualCopy, setManualCopy] = useState(0)

  useEffect(() => () => clearTimeout(copyTimerRef.current), [])
  useEffect(() => {
    if (manualCopy) selectForManualCopy(urlInputRef.current)
  }, [manualCopy])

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
  const qrCanvasRef = useRef(null)

  const handleCopy = async () => {
    if (!displayUrl) return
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

  const handleDownloadQR = () => {
    if (!displayUrl || !qrCanvasRef.current) return
    const canvas = qrCanvasRef.current
    const link = document.createElement('a')
    link.download = 'queue-qr-code.png'
    link.href = canvas.toDataURL('image/png')
    link.click()
  }

  const handleDownloadShareableImage = () => {
    if (!displayUrl || !qrCanvasRef.current) return
    const qrCanvas = qrCanvasRef.current
    const qrSize = 200
    const padding = 32
    const textHeight = 80
    const canvas = document.createElement('canvas')
    canvas.width = qrSize + padding * 2
    canvas.height = qrSize + padding * 2 + textHeight
    const ctx = canvas.getContext('2d')
    ctx.fillStyle = '#ffffff'
    ctx.fillRect(0, 0, canvas.width, canvas.height)
    ctx.drawImage(qrCanvas, padding, padding, qrSize, qrSize)
    ctx.fillStyle = '#1a1a1a'
    ctx.font = 'bold 18px system-ui, sans-serif'
    ctx.textAlign = 'center'
    ctx.fillText('Scan to queue music', canvas.width / 2, qrSize + padding + 28)
    ctx.font = '14px system-ui, sans-serif'
    ctx.fillStyle = '#666'
    const line2 = 'Or visit: ' + displayUrl
    const maxWidth = canvas.width - 24
    if (ctx.measureText(line2).width > maxWidth) {
      ctx.font = '12px system-ui, sans-serif'
    }
    ctx.fillText(line2, canvas.width / 2, qrSize + padding + 56)
    const link = document.createElement('a')
    link.download = 'queue-scan-me.png'
    link.href = canvas.toDataURL('image/png')
    link.click()
  }

  if (loading) {
    return (
      <Card>
        <CardContent className="py-12 text-center text-muted-foreground">Loading...</CardContent>
      </Card>
    )
  }

  return (
    <div className="w-full space-y-6">
      <PageHeader title="QR code" description="Let guests scan to open the queue. Use a custom URL if your public address differs." />
      <Card>
        <CardContent className="pt-6">
          <div className="flex flex-col sm:flex-row gap-6 items-start">
            {displayUrl && (
              <div className="flex w-full shrink-0 flex-col items-center gap-3 sm:w-auto">
                <div className="max-w-full rounded-xl border border-black/10 bg-white p-4">
                  <QRCodeSVG value={displayUrl} size={200} level="M" className="h-auto max-w-full" />
                </div>
                <div className="fixed -left-[9999px] top-0 w-[200px] h-[200px]" aria-hidden="true">
                  <QRCodeCanvas ref={qrCanvasRef} value={displayUrl} size={200} level="M" />
                </div>
                <span className="text-xs text-muted-foreground">Scan to open queue</span>
                <div className="flex flex-wrap justify-center gap-2">
                  <Button variant="outline" size="sm" onClick={handleDownloadQR}>
                    <Download className="h-4 w-4 mr-1" /> Download QR
                  </Button>
                  <Button variant="outline" size="sm" onClick={handleDownloadShareableImage}>
                    <ImageIcon className="h-4 w-4 mr-1" /> Shareable image
                  </Button>
                </div>
              </div>
            )}

            <div className="w-full min-w-0 flex-1 space-y-4">
              <div>
                <label htmlFor="qr-url" className="mb-1.5 block text-sm font-medium">Queue URL</label>
                <div className="flex flex-col sm:flex-row gap-2">
                  <Input
                    ref={urlInputRef}
                    id="qr-url"
                    value={customUrl}
                    onChange={(e) => {
                      setCustomUrl(e.target.value)
                      clearTimeout(copyTimerRef.current)
                      setCopyStatus('idle')
                    }}
                    placeholder="https://your-queue.com"
                    className="w-full font-mono"
                  />
                  <Button variant="outline" onClick={handleCopy} disabled={!displayUrl} className="sm:shrink-0">
                    {copyStatus === 'copied' ? 'Copied' : 'Copy'}
                  </Button>
                </div>
                <p role="status" className={copyStatus === 'failed' ? 'mt-2 text-xs text-foreground' : 'sr-only'}>
                  {copyStatus === 'copied'
                    ? 'Queue URL copied.'
                    : copyStatus === 'failed'
                      ? 'Could not copy automatically. The URL is selected so you can copy it yourself.'
                      : ''}
                </p>
                <p className="mt-2 text-xs text-muted-foreground">
                  Taken from the Queue URL in Configuration, or your public origin. Override it here for one-off use.
                </p>
              </div>
            </div>
          </div>
        </CardContent>
      </Card>
    </div>
  )
}

export default QrCode
