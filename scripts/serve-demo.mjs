import express from 'express'
import path from 'path'
import { fileURLToPath } from 'url'
import { existsSync, readFileSync } from 'fs'

const dist = path.join(path.dirname(fileURLToPath(import.meta.url)), '../demo-dist')
const PORT = parseInt(process.env.PORT || '3000', 10)

if (!existsSync(path.join(dist, 'index.html'))) {
  console.error('demo-dist/ not found. Run: npm run build:demo')
  process.exit(1)
}

const html = readFileSync(path.join(dist, 'index.html'), 'utf8')
const PREFIX = html.includes('/SpotiQueue/') ? '/SpotiQueue' : ''
const app = express()

if (PREFIX) app.get('/', (_req, res) => res.redirect(`${PREFIX}/`))
app.use(PREFIX || '/', express.static(dist, { index: 'index.html' }))
app.get(`${PREFIX}/admin/*`, (_req, res) => res.sendFile(path.join(dist, 'admin', 'index.html')))
app.get(`${PREFIX}/*`, (_req, res) => res.sendFile(path.join(dist, 'index.html')))

app.listen(PORT, () => {
  console.log('SpotiQueue demo')
  console.log(`  Guest:   http://127.0.0.1:${PORT}${PREFIX}/`)
  console.log(`  Bigscreen: http://127.0.0.1:${PORT}${PREFIX}/bigscreen`)
  console.log(`  Songs:   http://127.0.0.1:${PORT}${PREFIX}/songs`)
  console.log(`  Admin:   http://127.0.0.1:${PORT}${PREFIX}/admin/`)
})
