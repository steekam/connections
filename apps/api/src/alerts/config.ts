/**
 * Every alert threshold in one place. Edit a number here, deploy, and the checks follow.
 * What each alert means and what to do about it: docs/delivery/playbooks.md, "Alerts and usage watch".
 */
export const alertConfig = {
  /** The immediate check runs on this cron; the digest on `digestCron`. Keep both in wrangler.jsonc. */
  checkCron: '*/30 * * * *',
  digestCron: '0 7 * * *',

  /** 5xx responses as a share of all `api` requests. Too few requests means too little to judge. */
  serverErrors: { windowMinutes: 60, maxRate: 0.02, minRequests: 25 },

  /** A phone refused an older vault than it had already seen. One is enough. */
  vaultRollback: { windowMinutes: 60, maxCount: 0 },

  /** First uploads that failed, from phones that agreed to send reports. */
  firstUpload: { windowMinutes: 24 * 60, maxFailRate: 0.1, minAttempts: 5 },

  /**
   * Free-plan limits reset at 00:00 UTC. `warnAt` is where the alert starts; `limit` is the
   * plan's own number, shown so the email says how much room is left.
   */
  usage: {
    doRowsWritten: { label: 'Durable Object rows written', limit: 100_000, warnAt: 60_000 },
    d1RowsWritten: { label: 'D1 rows written', limit: 100_000, warnAt: 60_000 },
    d1RowsRead: { label: 'D1 rows read', limit: 5_000_000, warnAt: 3_000_000 },
    workerRequests: { label: 'Workers requests', limit: 100_000, warnAt: 60_000 },
    aeWrites: { label: 'Analytics Engine data points written', limit: 100_000, warnAt: 60_000 },
  },

  /** The least time between two emails of the same kind. */
  cooldownMinutes: {
    incident: 60,
    firstUpload: 6 * 60,
    usage: 6 * 60,
  },
} as const

export type AlertConfig = typeof alertConfig
export type UsageKey = keyof AlertConfig['usage']
