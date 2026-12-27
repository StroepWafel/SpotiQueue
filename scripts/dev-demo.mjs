import http from 'http'
import path from 'path'
import { fileURLToPath, pathToFileURL } from 'url'

const root = path.join(path.dirname(fileURLToPath(import.meta.url)), '..')
const PORT = parseInt(process.env.PORT || '3000', 10)
const PREFIX = '/SpotiQueue/'

const { createServer } = await import(pathToFileURL(path.join(root, 'client/node_modules/vite/dist/node/index.js')).href)
const server = http.createServer()

const start = (app) => createServer({
  configFile: path.join(root, app, 'vite.config.js'),
  root: path.join(root, app),
  mode: 'demo',
  cacheDir: path.join(root, app, 'node_modules/.vite-demo'),
  server: { middlewareMode: true, hmr: { server, path: `${app}-hmr` } },
  appType: 'spa'
})
const [client, admin] = await Promise.all([start('client'), start('admin')])

server.on('request', (req, res) => {
  const url = req.url || '/'
  if (url === '/' || url === PREFIX.slice(0, -1)) {
    res.writeHead(302, { Location: PREFIX }).end()
    return
  }
  if (url === `${PREFIX}admin`) {
    res.writeHead(302, { Location: `${PREFIX}admin/` }).end()
    return
  }
  const vite = url.startsWith(`${PREFIX}admin/`) ? admin : client
  vite.middlewares(req, res, () => res.writeHead(404).end('Not found'))
})

server.listen(PORT, () => {
  console.log(`Demo guest: http://localhost:${PORT}${PREFIX}`)
  console.log(`Demo admin: http://localhost:${PORT}${PREFIX}admin/`)
})
