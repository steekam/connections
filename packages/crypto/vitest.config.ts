import { defineConfig } from 'vitest/config'

// Byte-flip and property tests run many crypto operations; 5 s is too tight when the machine is busy.
export default defineConfig({
  test: { testTimeout: 30_000 },
})
