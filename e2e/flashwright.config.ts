import { defineConfig, devices } from 'flashwright/test'

// The servers' output is kept here so a test can find the log line of a request it made.
const logs = new URL('./.logs/', import.meta.url).pathname

// `E2E_PORT` moves both servers when another run holds the usual ports, with their own databases.
const port = Number(process.env.E2E_PORT ?? 8787)
const baseURL = `http://localhost:${port}`
// WebKit applies the policy's upgrade-insecure-requests to localhost too, so it needs https.
const secureURL = `https://localhost:${port + 1}`
const own = process.env.E2E_PORT ? `-${port}` : ''

// Tiers (docs/delivery/playbooks.md): the PR gate skips @quarantine everywhere and @multi on WebKit.
// E2E_FULL=1 (the nightly WebKit run) runs everything.
const full = process.env.E2E_FULL === '1'
const quarantined = full ? undefined : /@quarantine/
const multiAndQuarantined = full ? undefined : /@multi|@quarantine/

// A small phone, the size the screens are drawn for.
const viewport = { width: 390, height: 844 }

// Each server gets its own local database, migrated before it starts.
const worker = (args: string, url: string, state: string, log: string) => ({
  command: [
    `mkdir -p ${logs}`,
    `pnpm --filter @tawi/api exec wrangler d1 migrations apply DB --local --persist-to ${state}`,
    `pnpm --filter @tawi/api exec wrangler dev --persist-to ${state} ${args} 2>&1 | tee ${logs}${log}.log`,
  ].join(' && '),
  url: `${url}/api/health`,
  ignoreHTTPSErrors: true,
  // Never reuse: a server that is already up may hold a stale build or belong to another worktree.
  // E2E_REUSE=1 opts in when you keep one running while writing a test.
  reuseExistingServer: process.env.E2E_REUSE === '1',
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
    {
      name: 'chromium',
      use: { ...devices['Pixel 7'], viewport, baseURL },
      grepInvert: quarantined,
    },
    {
      name: 'webkit',
      use: { ...devices['iPhone 14'], viewport, baseURL: secureURL, ignoreHTTPSErrors: true },
      // Tests with several phones are slow and, on WebKit, were the only ones that flaked.
      // Chromium runs them; WebKit keeps every single-phone screen.
      grepInvert: multiAndQuarantined,
    },
  ],
  webServer: [
    worker(
      `--port ${port} --inspector-port ${port + 442}`,
      baseURL,
      `.wrangler/e2e-http${own}`,
      `http${own}`,
    ),
    worker(
      `--port ${port + 1} --inspector-port ${port + 443} --local-protocol https`,
      secureURL,
      `.wrangler/e2e-https${own}`,
      `https${own}`,
    ),
  ],
})
