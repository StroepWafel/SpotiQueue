import { defineConfig, loadEnv } from 'vite'
import react from '@vitejs/plugin-react'
import path from 'path'
import { fileURLToPath } from 'url'

const clientDir = path.dirname(fileURLToPath(import.meta.url))

export default defineConfig(({ mode }) => {
  const env = loadEnv(mode, process.cwd(), '')
  const isDemo = mode === 'demo' || mode === 'demo-local' || env.VITE_DEMO_MODE === 'true'
  const demoBase = mode === 'demo-local' ? '/' : '/SpotiQueue/'

  return {
    plugins: [react()],
    css: {
      postcss: path.join(clientDir, 'postcss.config.js'),
    },
    resolve: {
      alias: {
        '@': path.resolve(__dirname, './src'),
        '@demo': path.resolve(__dirname, 'src/demo'),
        '@shared': path.resolve(__dirname, '../shared'),
      },
    },
    base: isDemo ? demoBase : '/',
    build: {
      outDir: 'build',
    },
    server: {
      port: 3000,
      host: true,
      proxy: {
        // Instance-scoped API: /{slug}/api/* → OSS server on :5000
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
