import { mkdirSync, rmSync, readFileSync, writeFileSync, cpSync } from 'fs'
import { join, dirname } from 'path'
import { fileURLToPath } from 'url'
import { spawnSync } from 'child_process'

const root = join(dirname(fileURLToPath(import.meta.url)), '..')
const demoDist = join(root, 'demo-dist')
const mode = process.argv.includes('--local') ? 'demo-local' : 'demo'

function build(name, outDir) {
  const cwd = join(root, name)
  console.log(`Building ${name} (${mode})...`)
  const vite = join(cwd, 'node_modules/vite/bin/vite.js')
  const result = spawnSync(process.execPath, [vite, 'build', '--mode', mode, '--outDir', outDir, '--emptyOutDir'], {
    cwd,
    stdio: 'inherit',
    env: { ...process.env, NODE_ENV: 'production' }
  })
  if (result.status !== 0) process.exit(result.status ?? 1)
}

rmSync(demoDist, { recursive: true, force: true })
mkdirSync(demoDist, { recursive: true })

build('client', demoDist)
build('admin', join(demoDist, 'admin'))

const indexHtml = readFileSync(join(demoDist, 'index.html'), 'utf8')
writeFileSync(join(demoDist, '404.html'), indexHtml)
for (const page of ['display', 'bigscreen', 'songs']) {
  mkdirSync(join(demoDist, page), { recursive: true })
  writeFileSync(join(demoDist, page, 'index.html'), indexHtml)
}
cpSync(join(demoDist, 'admin', 'index.html'), join(demoDist, 'admin', '404.html'))

console.log('Demo build complete:', demoDist)
