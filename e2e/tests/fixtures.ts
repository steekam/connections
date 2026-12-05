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
      page.on('pageerror', (error) => problems.push(String(error)))
      page.on('console', (message) => {
        if (message.type() === 'error') problems.push(message.text())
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
