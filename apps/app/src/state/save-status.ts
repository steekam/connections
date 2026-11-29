import { createSignal } from 'solid-js'

/** `phone`: only on this phone so far. `everywhere`: the server has the locked copy too. */
export type SaveStatus = 'phone' | 'everywhere'

// WP-09 (sync) calls setSaveStatus. Until then, nothing leaves the phone.
export const [saveStatus, setSaveStatus] = createSignal<SaveStatus>('phone')

/** True while a change is still being written to the phone. */
export const [writing, setWriting] = createSignal(false)
