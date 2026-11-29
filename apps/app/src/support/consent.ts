/** Whether this phone may send reports (brief 39). Nothing is sent until the person agrees. */
import { createSignal } from 'solid-js'

export const CONSENT_KEY = 'tawi.reports'

export const CONSENT_SENTENCE =
  'Tawi may tell its team which screens are opened and what goes wrong, never names, family details or who you are.'

const read = (): boolean => {
  try {
    return globalThis.localStorage?.getItem(CONSENT_KEY) === 'on'
  } catch {
    return false
  }
}

// The signal draws the switch. `allowed` answers at once, which a signal does not.
let allowed = read()
const [sharing, setShown] = createSignal(allowed)

export { sharing }
export const reportsAllowed = (): boolean => allowed

export const setSharing = (on: boolean): void => {
  allowed = on
  setShown(on)
  try {
    globalThis.localStorage?.setItem(CONSENT_KEY, on ? 'on' : 'off')
  } catch {
    // Private mode: the choice lasts until the app closes.
  }
}

/** Whether the switch at sign-up starts on: yes, unless the person turned it off before. */
export const offeredAtSignUp = (): boolean => {
  try {
    return globalThis.localStorage?.getItem(CONSENT_KEY) !== 'off'
  } catch {
    return true
  }
}
