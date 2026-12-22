import { defineConfig } from 'vitest/config'

// One build for every test file: two at once write to the same Astro cache and fail.
export default defineConfig({ test: { globalSetup: './test/build.ts' } })
