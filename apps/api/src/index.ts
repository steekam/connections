import { env } from 'cloudflare:workers'
import { alertConfig } from './alerts/config'
import { scheduled } from './alerts/run'
import { makeApp } from './app'
import { purgeUnusedBlobs } from './handlers/blobs'
import { deleteExpiredFormLinks } from './handlers/forms'

export { TreeSync } from './tree-sync'

// Built once per isolate, at module scope, as Effect requires on Workers.
const app = makeApp(env)

export default {
  fetch: (request, _env, ctx) => app.fetch(request, ctx),
  scheduled: (controller, workerEnv, ctx) => {
    ctx.waitUntil(deleteExpiredFormLinks(workerEnv))
    if (controller.cron === alertConfig.digestCron) ctx.waitUntil(purgeUnusedBlobs(workerEnv))
    ctx.waitUntil(scheduled(controller, workerEnv))
  },
} satisfies ExportedHandler<Cloudflare.Env>
