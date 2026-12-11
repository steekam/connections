import { randomBytes } from 'node:crypto'
import { expect, test as base } from 'flashwright/test'

/**
 * Every test fails if the page throws, logs an error, breaks the Content Security Policy or
 * asks another origin for anything (docs/delivery/deployment.md).
 */
export const test = base.extend<{ problems: string[]; address: void }>({
  // Every family is kept on the server, so every test signs in; limits count per address.
  address: [
    async ({ context }, use) => {
      await context.setExtraHTTPHeaders({ 'cf-connecting-ip': randomBytes(8).toString('hex') })
      await use()
    },
    { auto: true },
  ],
  problems: [
    async ({ page, baseURL }, use) => {
      const problems: string[] = []
      // The app asks whether its session is still open (a 401 is the answer), and sends the locked
      // copy of the family in the background. WebKit reports a refused or cut-off fetch of either
      // as an error message or as a page error.
      const expected = (text: string) =>
        /\/api\/(accounts\/me|trees\b).*access control checks/.test(text)
      page.on('pageerror', (error) => {
        if (!expected(String(error))) problems.push(String(error))
      })
      page.on('console', (message) => {
        if (message.type() !== 'error' || expected(message.text())) return
        const { url } = message.location()
        // Reports are limited by address, and WebKit can send them without the test's own one.
        if (url.endsWith('/api/telemetry') && message.text().includes('429')) return
        problems.push(`${message.text()} ${url}`)
      })
      page.on('request', (request) => {
        const url = request.url()
        if (url.startsWith('http') && !url.startsWith(baseURL!)) problems.push(`request: ${url}`)
      })
      await use(problems)
      expect(problems).toEqual([])
    },
    { auto: true },
  ],
})

export { expect }
