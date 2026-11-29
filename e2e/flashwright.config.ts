import { defineConfig } from 'flashwright/test'

const baseURL = 'http://localhost:8787'

export default defineConfig({
  testDir: './tests',
  forbidOnly: Boolean(process.env.CI),
  use: { baseURL },
  webServer: {
    command: 'pnpm --filter @tawi/api exec wrangler dev --port 8787',
    url: `${baseURL}/api/health`,
    reuseExistingServer: !process.env.CI,
    timeout: 60_000,
  },
})
