import { defineConfig } from 'vite';
import { VitePWA } from 'vite-plugin-pwa';
import { execSync } from 'node:child_process';
const sha = (process.env.VERCEL_GIT_COMMIT_SHA || (() => { try { return execSync('git rev-parse HEAD').toString(); } catch { return 'dev'; } })()).trim().slice(0, 7);
const d = new Date(Date.now() + 7 * 3600e3).toISOString();
const APP_VERSION = `${d.slice(2, 10).replace(/-/g, '')}.${d.slice(11, 16).replace(':', '')}-${sha}`;
export default defineConfig({
  base: './',
  define: { __APP_VERSION__: JSON.stringify(APP_VERSION) },
  worker: { format: 'es' },
  server: { host: true },
  plugins: [VitePWA({
    registerType: 'prompt',
    workbox: { globPatterns: ['**/*.{js,css,html,png,svg,json,wasm}'], maximumFileSizeToCacheInBytes: 5 * 1024 * 1024, navigateFallback: 'index.html' },
    manifest: {
      name: 'Uranus Scan – Chấm trắc nghiệm', short_name: 'Uranus Scan', lang: 'vi', start_url: './', scope: './', display: 'standalone',
      background_color: '#7a1230', theme_color: '#7a1230', orientation: 'portrait',
      icons: [{ src: 'icon-192.png', sizes: '192x192', type: 'image/png' }, { src: 'icon-512.png', sizes: '512x512', type: 'image/png', purpose: 'any maskable' }],
    },
  })],
});
