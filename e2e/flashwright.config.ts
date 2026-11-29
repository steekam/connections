import { defineConfig, devices } from 'flashwright/test'

const baseURL = 'http://localhost:8787'
// WebKit applies the policy's upgrade-insecure-requests to localhost too, so it needs https.
const secureURL = 'https://localhost:8788'

// A small phone, the size the screens are drawn for.
const viewport = { width: 390, height: 844 }

const worker = (args: string, url: string) => ({
  command: `pnpm --filter @tawi/api exec wrangler dev ${args}`,
  url: `${url}/api/health`,
  ignoreHTTPSErrors: true,
  reuseExistingServer: !process.env.CI,
  timeout: 60_000,
})

export default defineConfig({
  testDir: './tests',
  forbidOnly: Boolean(process.env.CI),
  projects: [
    { name: 'chromium', use: { ...devices['Pixel 7'], viewport, baseURL } },
    {
      name: 'webkit',
      use: { ...devices['iPhone 14'], viewport, baseURL: secureURL, ignoreHTTPSErrors: true },
    },
  ],
  webServer: [
    worker('--port 8787 --inspector-port 9229', baseURL),
    worker('--port 8788 --inspector-port 9230 --local-protocol https', secureURL),
  ],
})
