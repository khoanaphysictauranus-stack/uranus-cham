import { defineConfig } from 'vite';
import { VitePWA } from 'vite-plugin-pwa';
export default defineConfig({
  base: './',
  worker: { format: 'es' },
  server: { host: true },
  plugins: [VitePWA({
    registerType: 'autoUpdate',
    workbox: { globPatterns: ['**/*.{js,css,html,png,svg,json,wasm}'], maximumFileSizeToCacheInBytes: 5 * 1024 * 1024, navigateFallback: 'index.html' },
    manifest: {
      name: 'Uranus Scan – Chấm trắc nghiệm', short_name: 'Uranus Scan', lang: 'vi', start_url: './', scope: './', display: 'standalone',
      background_color: '#7a1230', theme_color: '#7a1230', orientation: 'portrait',
      icons: [{ src: 'icon-192.png', sizes: '192x192', type: 'image/png' }, { src: 'icon-512.png', sizes: '512x512', type: 'image/png', purpose: 'any maskable' }],
    },
  })],
});
