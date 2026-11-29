import { configDefaults, defineConfig } from 'vitest/config'

// Timing tests run in test:perf, one at a time, so a busy machine does not fail the default run.
export default defineConfig({
  test: { exclude: [...configDefaults.exclude, 'test/**/*.perf.test.ts'] },
})
