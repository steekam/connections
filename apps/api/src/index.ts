import { env } from 'cloudflare:workers'
import { makeApp } from './app'

export { TreeSync } from './tree-sync'

// Built once per isolate, at module scope, as Effect requires on Workers.
const app = makeApp(env)

export default {
  fetch: (request, _env, ctx) => app.fetch(request, ctx),
} satisfies ExportedHandler<Cloudflare.Env>
