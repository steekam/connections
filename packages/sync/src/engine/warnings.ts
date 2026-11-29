/**
 * What the person should be told. The words never call something an attack that a normal event
 * can cause: an owner may drop a stream on purpose, and a phone may simply be behind.
 */
export type WarningCode =
  /** A rotation left out or cut short something this device holds (review 3, H1). */
  | 'work-left-out'
  /** This device holds another history of someone's changes than they wrote. */
  | 'history-conflict'
  /** Changes written under another device's Yjs client id were refused (review 3, L3). */
  | 'client-id'
  /** Someone's device saw a different membership log. */
  | 'different-members'
  /** Earlier changes of a stream never arrived, so later ones wait. */
  | 'missing-changes'
  /** The log holds keys for the reader's account that are not theirs. */
  | 'foreign-key'
  /** The server will not take this device's changes. */
  | 'cannot-send'
  /** The server holds less of this device's own changes than it once did. */
  | 'server-behind'

export type Warning = {
  /** The same trouble gives the same key, so it is told once. */
  key: string
  code: WarningCode
  /** Whose changes, when known. */
  accountId?: string
  detail?: string
  at: number
}

/** `who` is the name to show for `accountId`. */
export const warningText = (warning: Warning, who = 'someone in this family'): string => {
  switch (warning.code) {
    case 'work-left-out':
      return `Some changes by ${who} were left out when the keys of this family were changed. An owner may have chosen to leave them out. This phone keeps what it has; other phones may not show it.`
    case 'history-conflict':
      return `This phone and the sync service do not agree about earlier changes by ${who}. This phone keeps what it has. Ask an owner to check.`
    case 'client-id':
      return `A change from ${who}’s phone was not accepted, because it claimed to come from another phone. Ask an owner to check.`
    case 'different-members':
      return `${who}’s phone has a different list of who is in this family. Ask an owner to check.`
    case 'missing-changes':
      return `Some changes by ${who} have not arrived yet. Newer ones are waiting for them.`
    case 'foreign-key':
      return 'This family’s member list shows a key for you that is not yours. Ask an owner to remove it.'
    case 'cannot-send':
      return 'Your changes cannot be shared: your access to this family has changed. They stay on this phone.'
    case 'server-behind':
      return 'The sync service has lost some of your earlier changes. Your newer changes stay on this phone for now.'
  }
}
