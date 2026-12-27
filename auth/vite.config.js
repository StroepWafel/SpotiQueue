import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import path from 'path';
import { fileURLToPath } from 'url';

const authDir = path.dirname(fileURLToPath(import.meta.url));

export default defineConfig({
  plugins: [react()],
  base: '/account/',
  css: {
    // Plain CSS (no Tailwind); pin config so unified dev cwd does not break imports.
    postcss: path.join(authDir, 'postcss.config.js'),
  },
  server: {
    port: 3003,
    proxy: {
      '/api': { target: 'http://localhost:5000', changeOrigin: true }
    }
  },
  build: {
    outDir: 'build'
  }
});