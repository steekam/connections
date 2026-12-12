import { env } from 'cloudflare:workers'
import { checkNow } from './alerts/run'
import { makeApp } from './app'
import { purgeUnusedBlobs } from './handlers/blobs'
import { deleteExpiredFormLinks } from './handlers/forms'

export { TreeSync } from './tree-sync'

// Built once per isolate, at module scope, as Effect requires on Workers.
const app = makeApp(env)

export default {
  fetch: (request, _env, ctx) => app.fetch(request, ctx),
  scheduled: (_controller, workerEnv, ctx) => {
    ctx.waitUntil(deleteExpiredFormLinks(workerEnv))
    ctx.waitUntil(purgeUnusedBlobs(workerEnv))
    ctx.waitUntil(checkNow(workerEnv))
  },
} satisfies ExportedHandler<Cloudflare.Env>
