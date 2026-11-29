import { createSignal } from 'solid-js'

type InstallPromptEvent = Event & {
  prompt: () => Promise<void>
  userChoice: Promise<{ outcome: 'accepted' | 'dismissed' }>
}

let deferred: InstallPromptEvent | undefined

const [canInstall, setCanInstall] = createSignal(false)
export { canInstall }

/** Call once, before the app renders: Chrome fires `beforeinstallprompt` early. */
export const watchInstallPrompt = (): void => {
  window.addEventListener('beforeinstallprompt', (event) => {
    event.preventDefault()
    deferred = event as InstallPromptEvent
    setCanInstall(true)
  })
  window.addEventListener('appinstalled', () => setCanInstall(false))
}

export const promptInstall = async (): Promise<void> => {
  if (!deferred) return
  await deferred.prompt()
  await deferred.userChoice
  deferred = undefined
  setCanInstall(false)
}

export const isInstalled = (): boolean =>
  window.matchMedia('(display-mode: standalone)').matches ||
  (navigator as { standalone?: boolean }).standalone === true

/** iOS has no install prompt: the person uses Share, then "Add to Home Screen". */
export const isIos = (): boolean =>
  /iPad|iPhone|iPod/.test(navigator.userAgent) ||
  (navigator.userAgent.includes('Macintosh') && navigator.maxTouchPoints > 1)
