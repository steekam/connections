import { execFileSync } from 'node:child_process'
import solid from '@solidjs/vite-plugin'
import { defineConfig } from 'vite'
import { VitePWA } from 'vite-plugin-pwa'
import pkg from './package.json' with { type: 'json' }

const commit = (): string => {
  try {
    return execFileSync('git', ['rev-parse', '--short=8', 'HEAD'], { encoding: 'utf8' }).trim()
  } catch {
    return 'dev'
  }
}

export default defineConfig(({ command }) => ({
  define: {
    __APP_VERSION__: JSON.stringify(pkg.version),
    // Trusted-relative recovery is hidden unless a build asks for it: `TAWI_TRUSTED_RECOVERY=1`.
    __TRUSTED_RECOVERY__: JSON.stringify(process.env['TAWI_TRUSTED_RECOVERY'] === '1'),
    // "Ask for their side" is shown unless a build hides it: `TAWI_ASK_THEIR_SIDE=0`.
    __ASK_THEIR_SIDE__: JSON.stringify(process.env['TAWI_ASK_THEIR_SIDE'] !== '0'),
    // Photos of people are hidden unless a build asks for them: `TAWI_PHOTOS=1`.
    __PHOTOS__: JSON.stringify(process.env['TAWI_PHOTOS'] === '1'),
    __APP_BUILD__: JSON.stringify(commit()),
    // Only for the email offered when the app cannot send feedback itself. It is public.
    __SUPPORT_EMAIL__: JSON.stringify('kamauwanyee+tawi-support@gmail.com'),
    // Which telemetry sinks this build offers. `TELEMETRY_SINKS=console,beacon vite build` changes it.
    __TELEMETRY_SINKS__: JSON.stringify(
      process.env['TELEMETRY_SINKS'] ?? (command === 'serve' ? 'console,beacon' : 'beacon'),
    ),
  },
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
        background_color: '#fbf8f5',
        theme_color: '#172f2c',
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
    // Published with the site: the repository is public, so a source map reveals nothing more, and
    // an error report's frames can be turned back into source places (docs/architecture/telemetry.md).
    sourcemap: true,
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
}))
