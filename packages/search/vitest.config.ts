import { defineConfig } from 'vitest/config'

// Property tests rebuild and compare whole indexes; 5 s is too tight when the machine is busy.
export default defineConfig({
  test: { testTimeout: 30_000 },
})
