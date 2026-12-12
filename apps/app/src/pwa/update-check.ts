const HOUR_MS = 60 * 60_000
const MIN_GAP_MS = 5 * 60_000

export const throttle = (gapMs: number) => {
  let last = -Infinity
  return (now: number): boolean => {
    if (now - last < gapMs) return false
    last = now
    return true
  }
}

/** Asks the browser for a new service worker while the app stays open. */
export const watchForUpdates = (registration: ServiceWorkerRegistration): void => {
  const due = throttle(MIN_GAP_MS)
  const check = () => {
    if (document.visibilityState !== 'visible' || !navigator.onLine) return
    // No active worker means the first install has not finished.
    if (!registration.active || !due(Date.now())) return
    // A failed check is expected without a network, and the next one asks again.
    registration.update().catch(() => {})
  }
  document.addEventListener('visibilitychange', check)
  setInterval(check, HOUR_MS)
}
