/**
 * Every family is kept on the server from the moment it exists: locked with its own keys, with the
 * account as its only member until someone is let in. The server holds ciphertext and nothing it
 * does not already hold for a shared family.
 */
import { currentDevice } from '../state/family'

let running: Promise<boolean> | undefined

/** Sends this phone's family up if the server does not hold it yet. False when it could not. */
export const keepOnServer = (): Promise<boolean> =>
  (running ??= (async () => {
    try {
      const device = currentDevice()
      if (!device?.treeId) return false
      if (device.shared) return true
      const { publishFamily } = await import('./invites')
      await publishFamily()
      return true
    } catch (error) {
      // No internet, or a busy server: the family stays on the phone and goes up at the next unlock.
      console.warn(error)
      return false
    }
  })().finally(() => {
    running = undefined
  }))
