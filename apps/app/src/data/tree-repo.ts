import type { AccountId, PersonId, ReviewRecord, Sex, Suggestion, TreeId } from '@tawi/domain'
import { compactUpdates, mergeIntoDoc, openTreeDocs, type DocName, type TreeDocs } from '@tawi/sync'
import type { TawiDb } from './db'
import { createLocalStore } from './local-store'
import type { Vault } from './vault'

/** What this phone remembers about itself and its family. */
export type DeviceRecord = {
  accountId: AccountId
  treeId?: TreeId
  /** Which person in the tree is the one holding the phone. */
  meId?: PersonId
  /** People looked at lately, newest first. */
  recent: PersonId[]
  /** "Please check" cards the person has said are correct. */
  hidden: string[]
  /** The account holder's name. */
  name?: string
  /** Chosen at sign-up, used to make the account holder's own person in one tap. */
  selfSex?: Sex
  /** The hint line on the tree for a first family, until it is dismissed. */
  guide?: boolean
  /** Whether the recovery page has been saved. */
  kitSaved?: boolean
  /** The recovery page's own code, kept so that a backup needs no typing. */
  kit?: string
  /** A page shown but not yet saved, so that "Remind me later" does not change its words. */
  kitDraft?: string
  /** The open tree is kept in step with the server. */
  shared?: boolean
  /** Set by the first upload until the engine has queued the whole tree to be sent. */
  firstSend?: boolean
  /** The newest version of the account's vault this phone has seen, so an older one is refused. */
  vaultVersion?: number
  /** Invites this phone made and has not decided. Only this phone can check who answers them. */
  invites?: PendingInvite[]
  /** "Ask for their side" links this phone made. */
  formLinks?: FormLinkRecord[]
  /** Answers collected here that the family's inbox has not confirmed yet. */
  formAnswers?: CollectedAnswer[]
  /** An invite being joined: waiting for an owner to say yes. */
  join?: PendingJoin
  /** Other families this phone can read, besides the open one (cross-family links). */
  others?: HeldFamily[]
  /** Trusted-person recovery: who this phone trusts, and whom it helps (trusted-recovery.md). */
  trusted?: TrustedLocal
}

/** Public keys and names only. Nothing here opens the family. */
export type TrustedLocal = {
  /** People the keeper confirmed by their safety numbers, newest last. */
  people?: TrustedPerson[]
  /** Links made for people who have not been confirmed yet. */
  helperInvites?: HelperInviteLocal[]
  /** Families this phone holds a share for. */
  held?: HeldShareLocal[]
  /** Owners whose keys this phone confirmed, by account id. */
  owners?: Record<string, { name: string; record: ConfirmedRecord }>
  /** A link opened here: the person asked, and the numbers still to be typed. */
  helping?: { fragment: string; spokenCode?: string; ownerName: string; ownerAccountId: string }
  /** The first time this phone saw each request, on this phone's own clock. */
  sightings?: Record<string, { requestHash: string; firstSeenAt: number }>
  /** The Home prompt stays away until this time. */
  promptHiddenUntil?: number
  /** This phone just came back through trusted people: its old set is gone, so choose again. */
  justRecovered?: boolean
}

export type ConfirmedRecord = {
  accountId: string
  signPublicKey: string
  boxPublicKey: string
  source: 'qr' | 'safety-code'
}

export type TrustedPerson = { name: string; record: ConfirmedRecord; confirmedAt: number }

export type HelperInviteLocal = {
  id: string
  fragment: string
  spokenCode: string
  name: string
  expiresAt: number
}

export type HeldShareLocal = {
  ownerName: string
  share: {
    accountId: string
    setId: string
    generation: number
    threshold: number
    shareCount: number
    delaySeconds: number
    ownerFingerprint: string
  }
}

/** A family this phone held before another one was opened: read-only, as last seen. */
export type HeldFamily = { treeId: TreeId; title: string; shared: boolean }

/** What the invite said, kept because the link works only once. */
export type PendingJoin = {
  fragment: string
  spokenCode?: string
  inviterName: string
  treeId: string
  head: { seq: number; hash: number[] }
  inviter: { accountId: string; signPublicKey: number[] }
}

export type FormLinkRecord = {
  id: string
  /** Opens the answers (`createFormLink` in @tawi/crypto). Never sent. */
  secret: string
  treeId: TreeId
  /** The person the link asks about. The server is never told. */
  anchorId: PersonId
  expiresAt: number
}

export type CollectedAnswer = {
  treeId: TreeId
  suggestion: Suggestion
  /** Has photos, which only this account can open, so the family gets it once it is decided on. */
  held?: boolean
  /** Accepted or turned down here. */
  reviewed?: boolean
  /** The review, until it is queued for the inbox. */
  unsentReview?: ReviewRecord
}

export type PendingInvite = {
  id: string
  fragment: string
  spokenCode?: string
  role: 'owner' | 'editor' | 'viewer'
  /** What the owner calls the person invited. */
  name: string
  expiresAt: number
  /** The other owners could not be told when the link was made. */
  onlyHere?: boolean
}

const DEVICE_ID = 'local'

/** A change to one of the tree's documents, to be stored. */
export type DocUpdate = { name: DocName; update: Uint8Array }

const docId = (treeId: TreeId, name: DocName): string =>
  name === 'main' ? treeId : `${treeId}/details`

/** Everything the app keeps in IndexedDB goes through the vault. */
export const createTreeRepo = (db: TawiDb, vault: Vault) => {
  const store = createLocalStore(db, vault)
  return {
    async loadDevice(): Promise<DeviceRecord | undefined> {
      const row = await db.device.get(DEVICE_ID)
      if (!row) return undefined
      const plain = await vault.open('device', DEVICE_ID, row.sealed)
      return JSON.parse(new TextDecoder().decode(plain)) as DeviceRecord
    },
    async saveDevice(record: DeviceRecord): Promise<void> {
      const plain = new TextEncoder().encode(JSON.stringify(record))
      const sealed = await vault.seal('device', DEVICE_ID, plain)
      await db.device.put({ id: DEVICE_ID, updatedAt: Date.now(), sealed })
    },
    async loadTree(treeId: TreeId): Promise<TreeDocs | undefined> {
      const main = await store.readDoc(docId(treeId, 'main'), compactUpdates)
      if (main.length === 0) return undefined
      // The phone's own tree: its holder has details access.
      const details = await store.readDoc(docId(treeId, 'details'), compactUpdates)
      return openTreeDocs({ main, details })
    },
    /** Appends, so a second open tab never erases this one's changes. */
    async saveUpdates(treeId: TreeId, updates: readonly DocUpdate[]): Promise<void> {
      await store.appendUpdates(
        updates.map(({ name, update }) => ({ id: docId(treeId, name), update })),
      )
    },
    /** Brings an open tree up to date with what another tab stored. */
    async mergeStored(treeId: TreeId, docs: TreeDocs): Promise<void> {
      for (const name of ['main', 'details'] as const) {
        const doc = docs[name]
        if (!doc) continue
        for (const update of await store.readDoc(docId(treeId, name), compactUpdates)) {
          mergeIntoDoc(doc, update)
        }
      }
    },
  }
}

export type TreeRepo = ReturnType<typeof createTreeRepo>
