import { Context } from 'effect'
import type { TreeSync } from './tree-sync'

export interface Env {
  readonly ENVIRONMENT: 'dev' | 'preview' | 'production'
  /** Key for hashing tree ids in logs. A secret outside dev. */
  readonly LOG_HASH_KEY: string
  /** Key for hashing logins and password auth keys. A secret outside dev. */
  readonly AUTH_PEPPER: string
  readonly ASSETS: Fetcher
  readonly DB: D1Database
  readonly BLOBS: R2Bucket
  readonly TREE_SYNC: DurableObjectNamespace<TreeSync>
  readonly AUTH_LIMIT: RateLimit
  readonly API_LIMIT: RateLimit
}

/** The Worker's bindings, provided once per isolate. */
export class WorkerEnv extends Context.Service<WorkerEnv, Env>()('@tawi/api/WorkerEnv') {}

type WorkerBindings = Env

declare global {
  namespace Cloudflare {
    interface Env extends WorkerBindings {}
  }
}
