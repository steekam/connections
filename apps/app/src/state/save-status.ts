import { createSignal } from 'solid-js'

/**
 * `phone`: only on this phone so far. `everywhere`: the server has the locked copy too.
 * `sending`: shared, and changes are on their way. `offline`: shared, with no connection.
 * `removed`: this account is no longer in the family.
 */
export type SaveStatus = 'phone' | 'everywhere' | 'sending' | 'offline' | 'removed'

export const [saveStatus, setSaveStatus] = createSignal<SaveStatus>('phone')

/** True while a change is still being written to the phone. */
export const [deviceWriting, setWriting] = createSignal(false)
export const [sharedWriting, setSharedWriting] = createSignal(false)
export const writing = (): boolean => deviceWriting() || sharedWriting()

/** How many people can open the family: 1 until someone is let in. */
export const [memberCount, setMemberCount] = createSignal(1)

/** The sharing half of Home's summary line, for a family of `members` people who can open it. */
export const sharingWording = (members: number): string => {
  const others = members - 1
  if (others < 1) return 'only you can open it'
  return `shared with ${others} ${others === 1 ? 'other' : 'others'}`
}
