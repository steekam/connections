import { configDefaults, defineConfig } from 'vitest/config'

// Timing tests run in test:perf, one at a time, so a busy machine does not fail the default run.
export default defineConfig({
  // Property tests run hundreds of random families; 5 s is too tight when CI or a laptop is busy.
  test: { exclude: [...configDefaults.exclude, 'test/**/*.perf.test.ts'], testTimeout: 30_000 },
})
