import solid from '@solidjs/vite-plugin'
import { defineConfig } from 'vite'
import { VitePWA } from 'vite-plugin-pwa'

export default defineConfig({
  plugins: [
    solid(),
    VitePWA({
      strategies: 'injectManifest',
      srcDir: 'src',
      filename: 'sw.ts',
      // src/pwa/register.ts registers the worker.
      injectRegister: false,
      injectManifest: {
        globPatterns: ['**/*.{js,css,html,woff2,svg,png}'],
        // Workers Static Assets redirects /index.html to /, so cache the page under /.
        manifestTransforms: [
          (entries) => ({
            manifest: entries.map((entry) =>
              entry.url === 'index.html' ? { ...entry, url: '/' } : entry,
            ),
            warnings: [],
          }),
        ],
      },
      manifest: {
        id: '/',
        name: 'Tawi',
        short_name: 'Tawi',
        description: 'Know your people. A private family tree you share only with relatives.',
        lang: 'en',
        start_url: '/',
        scope: '/',
        display: 'standalone',
        background_color: '#fbfaf5',
        theme_color: '#f4b400',
        icons: [
          { src: '/icons/icon-192.png', sizes: '192x192', type: 'image/png' },
          { src: '/icons/icon-512.png', sizes: '512x512', type: 'image/png' },
          {
            src: '/icons/icon-maskable-512.png',
            sizes: '512x512',
            type: 'image/png',
            purpose: 'maskable',
          },
          { src: '/favicon.svg', sizes: 'any', type: 'image/svg+xml' },
        ],
      },
    }),
  ],
  // The UI SDK import()s its bottom sheet on idle and does not handle a failure. WebKit rejects
  // an import still loading when the page is left, so the module ships in a chunk that is
  // loaded with the app: the import() then needs no request. Other chunks still split.
  build: {
    rolldownOptions: {
      output: { codeSplitting: { groups: [{ name: 'ui', test: /[\\/]@ui-sdk[\\/]/ }] } },
    },
  },
  worker: { format: 'es' },
  // Without this, dev pre-bundling gives the app and @ui-sdk/solid two copies of the core.
  optimizeDeps: { exclude: ['@ui-sdk/core'] },
  server: {
    proxy: {
      '/api': 'http://localhost:8787',
    },
  },
})
