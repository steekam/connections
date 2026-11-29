import { defineConfig, devices } from 'flashwright/test'

const baseURL = 'http://localhost:8787'
// WebKit applies the policy's upgrade-insecure-requests to localhost too, so it needs https.
const secureURL = 'https://localhost:8788'

// A small phone, the size the screens are drawn for.
const viewport = { width: 390, height: 844 }

// Each server gets its own local database, migrated before it starts.
const worker = (args: string, url: string, state: string) => ({
  command: [
    `pnpm --filter @tawi/api exec wrangler d1 migrations apply DB --local --persist-to ${state}`,
    `pnpm --filter @tawi/api exec wrangler dev --persist-to ${state} ${args}`,
  ].join(' && '),
  url: `${url}/api/health`,
  ignoreHTTPSErrors: true,
  reuseExistingServer: !process.env.CI,
  timeout: 60_000,
})

export default defineConfig({
  testDir: './tests',
  forbidOnly: Boolean(process.env.CI),
  // Unlocking stretches a password on purpose, so screens that reload take longer.
  timeout: 60_000,
  // Password stretching and WASM loading are work Flashwright cannot see, so it must not decide
  // that a quiet page will never change.
  use: { failFastWhenIdle: false },
  projects: [
    { name: 'chromium', use: { ...devices['Pixel 7'], viewport, baseURL } },
    {
      name: 'webkit',
      use: { ...devices['iPhone 14'], viewport, baseURL: secureURL, ignoreHTTPSErrors: true },
    },
  ],
  webServer: [
    worker('--port 8787 --inspector-port 9229', baseURL, '.wrangler/e2e-http'),
    worker(
      '--port 8788 --inspector-port 9230 --local-protocol https',
      secureURL,
      '.wrangler/e2e-https',
    ),
  ],
})
