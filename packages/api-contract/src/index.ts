export * from './api'
export * from './errors'
export * from './middleware'
export * from './padme'
export * from './schemas'
export * from './telemetry'

/** WebSocket endpoint for tree sync (WP-09). Not part of `Api` because it upgrades the connection. */
export const syncPath = (treeId: string): string => `/sync/${treeId}`
