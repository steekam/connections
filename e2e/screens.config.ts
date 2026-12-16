import { defineConfig, devices } from 'flashwright/test'

// Draws docs/design/screens and the pictures of the Help guides (`mise run screens`). Not part of ci, verify or test:e2e.
const port = Number(process.env.SCREENS_PORT ?? 8797)
const state = '.wrangler/screens'

export default defineConfig({
  testDir: './screens',
  timeout: 600_000,
  workers: 1,
  // The pictures are the product: new or visibly different ones replace the files in docs and Help.
  updateSnapshots: 'changed',
  snapshotPathTemplate: `${new URL('../', import.meta.url).pathname}{arg}{ext}`,
  retries: 0,
  reporter: [['list']],
  use: {
    ...devices['Desktop Chrome'],
    baseURL: `http://localhost:${port}`,
    failFastWhenIdle: false,
    // Software drawing and no font hinting, so a corner is drawn the same on every run.
    launchOptions: {
      args: [
        '--disable-gpu',
        '--disable-skia-runtime-opts',
        '--disable-lcd-text',
        '--font-render-hinting=none',
        '--force-color-profile=srgb',
      ],
    },
  },
  projects: [{ name: 'screens' }],
  webServer: [
    {
      // A new database each run, so the invented accounts can be made again.
      command: [
        `rm -rf ../apps/api/${state}`,
        `pnpm --filter @tawi/api exec wrangler d1 migrations apply DB --local --persist-to ${state}`,
        `pnpm --filter @tawi/api exec wrangler dev --persist-to ${state} --port ${port} --inspector-port ${port + 442}`,
      ].join(' && '),
      url: `http://localhost:${port}/api/health`,
      reuseExistingServer: false,
      timeout: 60_000,
    },
  ],
})
