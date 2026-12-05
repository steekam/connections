import { defineConfig, devices } from 'flashwright/test'

// Read-mostly checks against the live app after a deploy. SMOKE_URL points at another origin,
// for example a preview.
export default defineConfig({
  testDir: '.',
  testMatch: 'smoke.spec.ts',
  timeout: 90_000,
  retries: 0,
  reporter: [['list']],
  use: {
    ...devices['Pixel 7'],
    viewport: { width: 390, height: 844 },
    baseURL: process.env.SMOKE_URL ?? 'https://app.tawi.steekam.me',
    failFastWhenIdle: false,
  },
  projects: [{ name: 'smoke' }],
})
