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
  /** Photo downloads, for each account and for each address, so that relatives on one Wi-Fi do not
   * use up API_LIMIT by looking at photos. */
  readonly PHOTO_LIMIT: RateLimit
  readonly PHOTO_IP_LIMIT: RateLimit
  readonly FEEDBACK_LIMIT: RateLimit
  /** Its own limit, so a flood of reports cannot use up the 300 a minute (or the daily AE writes). */
  readonly TELEMETRY_LIMIT: RateLimit
  readonly EVENTS: AnalyticsEngineDataset
  /** Git SHA of the build. Set at deploy with `--var RELEASE:<sha>`. */
  readonly RELEASE?: string
  /** Comma list of telemetry sinks: `console`, `analytics-engine`, `otlp-http`, `noop`. Default `analytics-engine`. */
  readonly TELEMETRY_SINKS?: string
  /** Base URL of an OTLP/HTTP collector. Only read when `otlp-http` is listed. */
  readonly OTLP_ENDPOINT?: string
  /** Collector headers as `name=value,name=value`. A secret. */
  readonly OTLP_HEADERS?: string
  /** Absent until Email Routing is set up (docs/delivery/deployment.md). Feedback is then only stored. */
  readonly SUPPORT_MAIL?: SendEmail
  readonly SUPPORT_EMAIL?: string
  /** Analytics Engine dataset the alerts read (the `EVENTS` binding's dataset). */
  readonly AE_DATASET?: string
  /** Account id and a read-only token ("Account Analytics: Read") for the alert checks. Secrets. */
  readonly CF_ACCOUNT_ID?: string
  readonly CF_API_TOKEN?: string
}

/** The Worker's bindings, provided once per isolate. */
export class WorkerEnv extends Context.Service<WorkerEnv, Env>()('@tawi/api/WorkerEnv') {}

type WorkerBindings = Env

declare global {
  namespace Cloudflare {
    interface Env extends WorkerBindings {}
  }
}
