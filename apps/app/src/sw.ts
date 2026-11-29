/// <reference lib="webworker" />
import { clientsClaim } from 'workbox-core'
import { cleanupOutdatedCaches, createHandlerBoundToURL, precacheAndRoute } from 'workbox-precaching'
import { NavigationRoute, registerRoute } from 'workbox-routing'

declare const self: ServiceWorkerGlobalScope & {
  __WB_MANIFEST: { url: string; revision: string | null }[]
}

// WP-17 replaces this stub: check the signed release manifest and every new asset hash.
const verifyUpdate = async (): Promise<boolean> => true

precacheAndRoute(self.__WB_MANIFEST)
cleanupOutdatedCaches()
registerRoute(
  new NavigationRoute(createHandlerBoundToURL('/index.html'), {
    denylist: [/^\/api\//, /^\/sync\//],
  }),
)
clientsClaim()

// A new version waits until the person accepts it in the app.
self.addEventListener('message', (event) => {
  if ((event.data as { type?: string } | null)?.type !== 'SKIP_WAITING') return
  event.waitUntil(
    verifyUpdate().then((ok) => {
      if (ok) return self.skipWaiting()
    }),
  )
})
