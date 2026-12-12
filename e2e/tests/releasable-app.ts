/**
 * The app behind a proxy of its own, where a test can publish a new service worker. The files the
 * other tests load stay as they are.
 */
import { createServer, request as send } from 'node:http'
import type { IncomingMessage } from 'node:http'
import { connect } from 'node:net'
import type { AddressInfo } from 'node:net'
import { test as base } from './fixtures'

const target = Number(process.env.E2E_PORT ?? 8787)

const serve = async () => {
  let released = false

  const server = createServer((request, response) => {
    const republished = released && request.url === '/sw.js'
    const headers = { ...request.headers }
    if (republished) {
      // The browser would otherwise be told that its copy is still current.
      delete headers['if-none-match']
      // Text cannot be added to the end of a compressed file.
      delete headers['accept-encoding']
    }
    const upstream = send(
      { port: target, path: request.url, method: request.method, headers },
      (answer: IncomingMessage) => {
        const answered = { ...answer.headers }
        // WebKit would send the proxy's http requests to https.
        const policy = answered['content-security-policy']
        if (typeof policy === 'string') {
          answered['content-security-policy'] = policy.replace('upgrade-insecure-requests', '')
        }
        if (!republished) {
          response.writeHead(answer.statusCode!, answered)
          answer.pipe(response)
          return
        }
        delete answered['content-length']
        delete answered['etag']
        response.writeHead(answer.statusCode!, answered)
        answer.pipe(response, { end: false })
        answer.on('end', () => response.end('\n// a new version\n'))
      },
    )
    request.pipe(upstream)
  })

  // The family syncs over a WebSocket.
  server.on('upgrade', (request, socket, head) => {
    const upstream = connect(target, 'localhost', () => {
      const lines = [`${request.method} ${request.url} HTTP/1.1`]
      for (let i = 0; i < request.rawHeaders.length; i += 2) {
        lines.push(`${request.rawHeaders[i]}: ${request.rawHeaders[i + 1]}`)
      }
      upstream.write(`${lines.join('\r\n')}\r\n\r\n`)
      upstream.write(head)
      socket.pipe(upstream).pipe(socket)
    })
    upstream.on('error', () => socket.destroy())
    socket.on('error', () => upstream.destroy())
  })

  await new Promise<void>((resolve) => server.listen(0, resolve))
  return {
    url: `http://localhost:${(server.address() as AddressInfo).port}`,
    release: () => {
      released = true
    },
    close: () => {
      server.close()
      server.closeAllConnections()
    },
  }
}

export const test = base.extend<{ app: Awaited<ReturnType<typeof serve>> }>({
  // Playwright reads a fixture's dependencies from the braces, even when there are none.
  // eslint-disable-next-line no-empty-pattern
  app: async ({}, use) => {
    const app = await serve()
    await use(app)
    app.close()
  },
  baseURL: async ({ app }, use) => use(app.url),
})
