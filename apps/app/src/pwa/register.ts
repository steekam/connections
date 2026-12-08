import { reportSwUpdate } from '../support/telemetry'
import { showToast } from '../ui/toast'
import { serviceWorkerUrl } from './trusted-types'

const offerUpdate = (waiting: ServiceWorker): void => {
  reportSwUpdate('offered')
  showToast('A new version of Tawi is ready.', {
    action: {
      label: 'Update now',
      onAction: () => {
        navigator.serviceWorker.addEventListener(
          'controllerchange',
          () => {
            reportSwUpdate('applied')
            location.reload()
          },
          { once: true },
        )
        waiting.postMessage({ type: 'SKIP_WAITING' })
      },
    },
    duration: Infinity,
  })
}

// A dropped script fetch costs offline support until the next visit, so ask once more.
const registerTwice = async (): Promise<ServiceWorkerRegistration> => {
  try {
    return await navigator.serviceWorker.register(serviceWorkerUrl())
  } catch {
    await new Promise<void>((resolve) => setTimeout(resolve, 1_000))
    return navigator.serviceWorker.register(serviceWorkerUrl())
  }
}

// Registered by hand: workbox-window passes a plain string, which Trusted Types refuses.
export const registerServiceWorker = async (): Promise<void> => {
  if (!import.meta.env.PROD || !('serviceWorker' in navigator)) return
  const registration = await registerTwice().catch((error: unknown) => {
    reportSwUpdate('failed')
    throw error
  })
  // An update replaces an active worker. On a first install there is none, or it is this one:
  // the page may be claimed before it hears that the worker was installed.
  const offer = (worker: ServiceWorker | null) => {
    if (worker && registration.active && registration.active !== worker) offerUpdate(worker)
  }
  offer(registration.waiting)
  registration.addEventListener('updatefound', () => {
    const worker = registration.installing
    worker?.addEventListener('statechange', () => {
      if (worker.state === 'installed') offer(worker)
      if (worker.state === 'redundant' && navigator.serviceWorker.controller) {
        reportSwUpdate('failed')
      }
    })
  })
}
