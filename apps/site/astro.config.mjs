import { defineConfig } from 'astro/config'

// Stylesheets stay external and no asset becomes a data: URI, so the CSP needs no exceptions.
export default defineConfig({
  site: 'https://tawi.steekam.me',
  build: { inlineStylesheets: 'never' },
  // The pictures are flat colour and text: lossless WebP is sharper than a lossy one, and smaller.
  // Without loss, quality is how hard the encoder works.
  image: {
    service: {
      entrypoint: 'astro/assets/services/sharp',
      config: { webp: { lossless: true, quality: 100, effort: 6 } },
    },
  },
  vite: { build: { assetsInlineLimit: 0 } },
})
