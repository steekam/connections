import { defineConfig } from 'astro/config'

// Stylesheets stay external so the CSP (style-src 'self') needs no 'unsafe-inline'.
export default defineConfig({
  build: { inlineStylesheets: 'never' },
})
