import { env } from 'cloudflare:workers'
import { makeApp } from './app'

export { TreeSync } from './tree-sync'

// Built once per isolate, at module scope, as Effect requires on Workers.
const app = makeApp(env)

export default {
  fetch: (request) => app.fetch(request),
} satisfies ExportedHandler<Cloudflare.Env>
