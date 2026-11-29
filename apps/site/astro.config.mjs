import { defineConfig } from 'astro/config'

// Stylesheets stay external and no asset becomes a data: URI, so the CSP needs no exceptions.
export default defineConfig({
  build: { inlineStylesheets: 'never' },
  vite: { build: { assetsInlineLimit: 0 } },
})
