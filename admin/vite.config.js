import { defineConfig, loadEnv } from 'vite'
import react from '@vitejs/plugin-react'
import path from 'path'
import { fileURLToPath } from 'url'

const adminDir = path.dirname(fileURLToPath(import.meta.url))

export default defineConfig(({ command, mode }) => {
  const env = loadEnv(mode, process.cwd(), '')
  const isDemo = mode === 'demo' || mode === 'demo-local' || env.VITE_DEMO_MODE === 'true'

  let base = '/'
  const unifiedDev =
    command === 'serve' &&
    (process.env.SPOTIQUEUE_DEV_UNIFIED === '1' || process.env.SPOTIQUEUE_DEV_UNIFIED === 'true')
  if (unifiedDev) {
    base = '/_admin/'
  } else if (command === 'build') {
    if (isDemo && mode === 'demo-local') {
      base = '/admin/'
    } else if (isDemo) {
      base = '/SpotiQueue/admin/'
    } else {
      base = '/_admin/'
    }
  }

  return {
    base,
    plugins: [react()],
    css: {
      postcss: path.join(adminDir, 'postcss.config.js'),
    },
    resolve: {
      alias: {
        '@': path.resolve(__dirname, './src'),
        '@demo': path.resolve(__dirname, '../client/src/demo'),
        '@shared': path.resolve(__dirname, '../shared'),
      },
    },
    build: {
      outDir: 'build',
    },
    server: {
      port: 3002,
      host: true,
      proxy: {
        '^/(?!account|api|_admin|@vite|@fs|@id|node_modules)[^/]+/api': {
          target: 'http://localhost:5000',
          changeOrigin: true,
        },
        '/api': {
          target: 'http://localhost:5000',
          changeOrigin: true,
        },
      },
    },
  }
})
