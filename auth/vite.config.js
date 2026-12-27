import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import path from 'path';
import { fileURLToPath } from 'url';

const root = path.dirname(fileURLToPath(import.meta.url));

export default defineConfig({
  plugins: [react()],
  base: '/account/',
  css: {
    postcss: path.join(root, 'postcss.config.js'),
  },
  resolve: {
    alias: {
      '@': path.resolve(root, './src'),
      '@shared': path.resolve(root, '../shared')
    }
  },
  server: {
    port: 3003,
    fs: { allow: [root, path.resolve(root, '../shared')] },
    proxy: {
      '/api': { target: 'http://localhost:5000', changeOrigin: true }
    }
  },
  build: {
    outDir: 'build'
  }
});
