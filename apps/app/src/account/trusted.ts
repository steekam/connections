/**
 * People I trust (docs/architecture/trusted-recovery.md): the keeper's side (choosing three people,
 * making the set), a trusted person's side (saying yes, answering a request) and the new phone's
 * side (asking, waiting, coming back). Loaded only by the screens that need it.
 */
import type { AccountId, InviteId, RecoveryRequestId } from '@tawi/api-contract'
import {
  DEFAULT_RECOVERY_DELAY_SECONDS,
  acceptRecoveryShare,
  approveRecoveryRequest,
  combineRecoveryShares,
  confirmSafetyCode,
  createHelperInvite,
  createRecoveryRequest,
  createSocialRecovery,
  exportConfirmedIdentity,
  identityCheckFromText,
  identityCheckFromWords,
  importConfirmedIdentity,
  init,
  inviteBindingMac,
  observeRecoveryRequest,
  openHelperNote,
  parseInviteFragment,
  recoveryIdentityCheck,
  recoveryRequestFromSecret,
  recoveryRequestProof,
  recoveryRequestProofHash,
  recoveryRequestSecret,
  recoveryRequestWords,
  safetyCode,
  signOwnerApproval,
  unlockInvite,
  verifyInviteBinding,
  type HeldRecoveryShare,
  type IdentityCheck,
  type RecoveryRequest,
  type VerifiedIdentity,
} from '@tawi/crypto'
import type { HelperInviteLocal, TrustedLocal, TrustedPerson } from '../data/tree-repo'
import { currentDevice, updateDevice } from '../state/family'
import { trackWay } from '../support/telemetry'
import {
  finishArrival,
  accountRow,
  freshProof,
  myIdentity,
  signer,
  wrapForTrustedPeople,
  ensureSession,
  type LockChoice,
} from './account'
import { api, refusal } from './api'

/** Fixed for everyone: any two of three (trusted-recovery.md). */
export const PEOPLE = 3
export const THRESHOLD = 2
const INVITE_MS = 7 * 24 * 60 * 60 * 1000
const WEEK_MS = 7 * 24 * 60 * 60 * 1000
/** More than a handful: the Home prompt waits for a family this size. */
export const MANY_PEOPLE = 6
/** A few: the hub offers trusted people from here. */
export const A_FEW_PEOPLE = 3

const asAccount = (id: string) => id as unknown as AccountId
const asInvite = (id: string) => id as unknown as InviteId
const asRequest = (id: string) => id as unknown as RecoveryRequestId

const b64url = (data: Uint8Array): string =>
  btoa(String.fromCharCode(...data))
    .replaceAll('+', '-')
    .replaceAll('/', '_')
    .replaceAll('=', '')

const fromB64url = (text: string): Uint8Array =>
  Uint8Array.from(atob(text.replaceAll('-', '+').replaceAll('_', '/')), (c) => c.charCodeAt(0))

/**
 * How long a request waits. The one exception to the fixed 24 hours is a test build, where the
 * browser's own storage can shorten it so that a test need not wait a day.
 */
export const delaySeconds = (): number => {
  try {
    const set = Number(localStorage.getItem('tawi-test-recovery-delay'))
    if (Number.isInteger(set) && set >= 0 && localStorage.getItem('tawi-test-recovery-delay')) {
      return set
    }
  } catch {
    // No storage: the real delay.
  }
  return DEFAULT_RECOVERY_DELAY_SECONDS
}

// --- What this phone keeps ---------------------------------------------------------------------

export const trustedLocal = (): TrustedLocal => currentDevice()?.trusted ?? {}

const keep = (change: (current: TrustedLocal) => TrustedLocal): void =>
  updateDevice({ trusted: change(trustedLocal()) })

export const trustedPeople = (): TrustedPerson[] => trustedLocal().people ?? []

export const openHelperInvites = (): HelperInviteLocal[] =>
  (trustedLocal().helperInvites ?? []).filter((invite) => invite.expiresAt > Date.now())

// --- The keeper: asking people, choosing three ------------------------------------------------

/** Makes a link and a spoken code for one person, and keeps them until the person has answered. */
export const askPerson = async (name: string): Promise<HelperInviteLocal> => {
  await init()
  await ensureSession()
  const { accountId } = signer()
  const owner = myIdentity()
  const id = crypto.randomUUID().replaceAll('-', '').toUpperCase().slice(0, 26)
  const expiresAt = Date.now() + INVITE_MS
  try {
    const created = await createHelperInvite({
      inviteId: id,
      ownerAccountId: accountId,
      ownerName: currentDevice()?.name ?? '',
      owner,
    })
    await api((c) =>
      c.helperInvites.create({
        payload: {
          id: asInvite(id),
          proofHash: created.proofHash,
          sealedNote: created.sealedNote,
          expiresAt,
        },
      }),
    )
    created.keys.dispose()
    const local: HelperInviteLocal = {
      id,
      fragment: created.fragment,
      spokenCode: created.spokenCode,
      name,
      expiresAt,
    }
    keep((current) => ({ ...current, helperInvites: [...(current.helperInvites ?? []), local] }))
    return local
  } finally {
    owner.dispose()
  }
}

export const helperLink = (invite: HelperInviteLocal): string =>
  `${window.location.origin}/h#${invite.fragment}`

export const cancelPersonInvite = async (id: string): Promise<void> => {
  await ensureSession()
  await api((c) => c.helperInvites.revoke({ params: { inviteId: asInvite(id) } }))
  keep((current) => ({
    ...current,
    helperInvites: (current.helperInvites ?? []).filter((invite) => invite.id !== id),
  }))
}

/** Someone who opened a link and asked: their keys came with the link, not from the server. */
export type Arrived = { invite: HelperInviteLocal; identity: VerifiedIdentity; safetyCode: string }

export const arrivedPeople = async (): Promise<Arrived[]> => {
  const pending = openHelperInvites()
  if (pending.length === 0) return []
  await init()
  await ensureSession()
  const listed = await api((c) => c.helperInvites.list())
  const found: Arrived[] = []
  for (const entry of pending) {
    const state = listed.find((item) => item.id === entry.id)
    if (!state?.redeemed) continue
    const keys = await unlockInvite(parseInviteFragment(entry.fragment), entry.spokenCode)
    try {
      const identity = verifyInviteBinding(
        keys,
        {
          accountId: state.redeemed.accountId,
          signPublicKey: state.redeemed.signPk,
          boxPublicKey: state.redeemed.boxPk,
        },
        state.redeemed.bindingMac,
      )
      found.push({
        invite: entry,
        identity,
        safetyCode: safetyCode(identity.signPublicKey, identity.boxPublicKey),
      })
    } catch (error) {
      // Keys that do not match the link are never offered.
      console.warn(error)
    } finally {
      keys.dispose()
    }
  }
  return found
}

/** The person read their safety numbers aloud and the keeper typed them. Throws if they differ. */
export const confirmPerson = async (arrived: Arrived, heard: string): Promise<void> => {
  const confirmed = confirmSafetyCode(arrived.identity, heard)
  const person: TrustedPerson = {
    name: arrived.invite.name,
    record: exportConfirmedIdentity(confirmed),
    confirmedAt: Date.now(),
  }
  keep((current) => ({
    ...current,
    people: [
      ...(current.people ?? []).filter((p) => p.record.accountId !== person.record.accountId),
      person,
    ],
    helperInvites: (current.helperInvites ?? []).filter(
      (invite) => invite.id !== arrived.invite.id,
    ),
  }))
  // The link stays on the server: the helper opens it again to check the keeper's numbers.
}

export type SetStatus = {
  lastGeneration: number
  set: {
    generation: number
    createdAt: number
    trustees: { trusteeId: string; accepted: boolean }[]
  } | null
}

export const setStatus = async (): Promise<SetStatus> => {
  await ensureSession()
  const { lastGeneration, set } = await api((c) => c.socialRecovery.mySocial())
  return {
    lastGeneration,
    set: set && {
      generation: set.generation,
      createdAt: set.createdAt,
      trustees: set.trustees.map((t) => ({ trusteeId: t.trusteeId, accepted: t.accepted })),
    },
  }
}

/** Makes the set from the three confirmed people and replaces any older one. */
export const makeSet = async (password?: string): Promise<void> => {
  await init()
  const people = trustedPeople()
  if (people.length !== PEOPLE) throw new Error('three-people')
  await ensureSession()
  const { lastGeneration } = await setStatus()
  const owner = myIdentity()
  try {
    const delay = delaySeconds()
    const setup = await createSocialRecovery({
      accountId: signer().accountId,
      owner,
      generation: lastGeneration + 1,
      threshold: THRESHOLD,
      delaySeconds: delay,
      trustees: people.map((person) => importConfirmedIdentity(person.record)),
    })
    const wrappedUmk = wrapForTrustedPeople(setup.unlockKey)
    setup.unlockKey.dispose()
    const proof = await freshProof(password)
    await api((c) =>
      c.socialRecovery.configureSocial({
        payload: {
          setId: setup.setId,
          generation: setup.generation,
          threshold: THRESHOLD,
          delaySeconds: delay,
          wrappedUmk,
          shares: setup.shares.map((share) => ({
            trusteeId: asAccount(share.trusteeId),
            sealedShare: share.sealedShare,
          })),
          proof,
        },
      }),
    )
    trackWay('people-i-trust')
  } finally {
    owner.dispose()
  }
}

/**
 * Takes one person out. Their share stops working at once: the set goes, and the other two stay
 * confirmed until a third person is chosen and a new set is made.
 */
export const removePerson = async (accountId: string, password?: string): Promise<void> => {
  const { set } = await setStatus()
  if (set) {
    const proof = await freshProof(password)
    await api((c) => c.socialRecovery.removeSocial({ payload: { proof } }))
  }
  keep((current) => ({
    ...current,
    people: (current.people ?? []).filter((person) => person.record.accountId !== accountId),
  }))
}

// --- A trusted person: saying yes ---------------------------------------------------------------

/** Opens a helper link once: who is asking. The numbers are still to be typed. */
export const openHelperLink = async (fragment: string, spokenCode: string): Promise<void> => {
  await init()
  const link = parseInviteFragment(fragment)
  const keys = await unlockInvite(link, spokenCode)
  try {
    const answer = await api((c) =>
      c.helperInvites.open({
        params: { inviteId: asInvite(link.inviteId) },
        payload: { proof: keys.proof },
      }),
    )
    const note = openHelperNote(keys, answer.sealedNote)
    keep((current) => ({
      ...current,
      helping: {
        fragment,
        spokenCode,
        ownerName: note.ownerName,
        ownerAccountId: note.ownerAccountId,
      },
    }))
  } finally {
    keys.dispose()
  }
}

/** Sends this account's keys with the link's proof, so the keeper can check them. */
export const answerHelperLink = async (): Promise<void> => {
  const helping = trustedLocal().helping
  if (!helping) throw new Error('no-link')
  await init()
  await ensureSession()
  const link = parseInviteFragment(helping.fragment)
  const keys = await unlockInvite(link, helping.spokenCode)
  const me = signer()
  const identity = myIdentity()
  try {
    await api((c) =>
      c.helperInvites.redeem({
        params: { inviteId: asInvite(link.inviteId) },
        payload: {
          proof: keys.proof,
          bindingMac: inviteBindingMac(keys, {
            accountId: me.accountId,
            signPublicKey: identity.signPublicKey,
            boxPublicKey: identity.boxPublicKey,
          }),
        },
      }),
    )
  } finally {
    keys.dispose()
    identity.dispose()
  }
}

/** The keeper read their safety numbers aloud and this person typed them. */
export const confirmKeeper = async (heard: string): Promise<void> => {
  const helping = trustedLocal().helping
  if (!helping) throw new Error('no-link')
  await init()
  await ensureSession()
  const link = parseInviteFragment(helping.fragment)
  const keys = await unlockInvite(link, helping.spokenCode)
  try {
    const answer = await api((c) =>
      c.helperInvites.open({
        params: { inviteId: asInvite(link.inviteId) },
        payload: { proof: keys.proof },
      }),
    )
    const note = openHelperNote(keys, answer.sealedNote)
    const confirmed = confirmSafetyCode(note.owner, heard)
    keep((current) => ({
      ...current,
      helping: undefined,
      owners: {
        ...current.owners,
        [note.ownerAccountId]: { name: note.ownerName, record: exportConfirmedIdentity(confirmed) },
      },
    }))
  } finally {
    keys.dispose()
  }
}

export const myAccountSafetyCode = (): string => {
  const identity = myIdentity()
  const code = safetyCode(identity.signPublicKey, identity.boxPublicKey)
  identity.dispose()
  return code
}

/**
 * Takes the shares sealed to this account: each one from a keeper this phone has confirmed is
 * checked and kept. Shares that are gone from the server are forgotten. Returns the keepers this
 * phone now helps.
 */
export const syncShares = async (): Promise<TrustedLocal['held']> => {
  await init()
  await ensureSession()
  const sealed = await api((c) => c.socialRecovery.heldShares())
  const owners = trustedLocal().owners ?? {}
  const identity = myIdentity()
  try {
    let held = trustedLocal().held ?? []
    held = held.filter((entry) => sealed.some((item) => item.accountId === entry.share.accountId))
    for (const item of sealed) {
      const owner = owners[item.accountId]
      const current = held.find((entry) => entry.share.accountId === item.accountId)
      if (!owner) continue
      if (current && current.share.setId === item.setId) continue
      try {
        const accepted = acceptRecoveryShare(
          identity,
          item.sealedShare,
          importConfirmedIdentity(owner.record),
          current?.share,
        )
        await api((c) =>
          c.socialRecovery.acceptShare({
            params: { accountId: asAccount(item.accountId) },
            payload: { setId: item.setId },
          }),
        )
        held = [
          ...held.filter((entry) => entry.share.accountId !== item.accountId),
          { ownerName: owner.name, share: accepted },
        ]
      } catch (error) {
        // A share this phone cannot check is left alone, never accepted.
        console.warn(error)
      }
    }
    keep((state) => ({ ...state, held }))
    return held
  } finally {
    identity.dispose()
  }
}

export const stepDown = async (ownerAccountId: string): Promise<void> => {
  await ensureSession()
  await api((c) =>
    c.socialRecovery.leaveShare({ params: { accountId: asAccount(ownerAccountId) } }),
  )
  keep((current) => ({
    ...current,
    held: (current.held ?? []).filter((entry) => entry.share.accountId !== ownerAccountId),
  }))
}

// --- A trusted person: answering a request -----------------------------------------------------

export type Incoming = {
  id: string
  ownerAccountId: string
  ownerName: string
  requestPk: Uint8Array
  /** When this phone may answer, counted from the first time it saw the request, on its own clock. */
  waitUntil: number
  ownerSaidYes: boolean
  answered: boolean
}

export const incoming = async (): Promise<Incoming[]> => {
  await init()
  await ensureSession()
  const [requests, held] = await Promise.all([
    api((c) => c.socialRecovery.requests()),
    syncShares(),
  ])
  const found: Incoming[] = []
  for (const request of requests) {
    if (request.role !== 'trustee') continue
    const mine = held?.find((entry) => entry.share.accountId === request.accountId)
    if (!mine || mine.share.setId !== request.setId) continue
    const sighting = sightingOf(request.id, request.requestPk)
    found.push({
      id: request.id,
      ownerAccountId: request.accountId,
      ownerName: mine.ownerName,
      requestPk: request.requestPk,
      waitUntil: sighting.firstSeenAt + mine.share.delaySeconds * 1000,
      ownerSaidYes: request.ownerApproval !== null,
      answered: request.answered,
    })
  }
  return found
}

const sightingOf = (requestId: string, requestPk: Uint8Array) => {
  const known = trustedLocal().sightings?.[requestId]
  if (known) return known
  const sighting = observeRecoveryRequest(requestPk, Date.now())
  keep((current) => ({ ...current, sightings: { ...current.sightings, [requestId]: sighting } }))
  return sighting
}

/** What a trusted person reads out so that the person asking knows whose share this was. */
export type IdentityCheckToRead = { text: string; words: string[] }

/**
 * The spoken check passed: reseals the share for the request and signs the approval. Throws
 * `too-early` until this phone has waited the keeper's delay, and `mismatch` for words that are
 * not the request's.
 */
export const answerRequest = async (
  requestId: string,
  heardWords: string,
): Promise<IdentityCheckToRead> => {
  await init()
  await ensureSession()
  const [requests, shares] = await Promise.all([
    api((c) => c.socialRecovery.requests()),
    api((c) => c.socialRecovery.heldShares()),
  ])
  const request = requests.find((r) => r.id === requestId && r.role === 'trustee')
  if (!request || request.role !== 'trustee') throw new Error('gone')
  const sealed = shares.find((s) => s.accountId === request.accountId && s.setId === request.setId)
  const mine = trustedLocal().held?.find((entry) => entry.share.accountId === request.accountId)
  if (!sealed || !mine) throw new Error('gone')
  const identity = myIdentity()
  try {
    const { resealedShare, approval } = approveRecoveryRequest(identity, signer().accountId, {
      share: mine.share as HeldRecoveryShare,
      sealedShare: sealed.sealedShare,
      requestPublicKey: request.requestPk,
      heardWords,
      sighting: sightingOf(requestId, request.requestPk),
      now: Date.now(),
      ...(request.ownerApproval ? { ownerApproval: request.ownerApproval } : {}),
    })
    await api((c) =>
      c.socialRecovery.respond({
        params: { requestId: asRequest(requestId) },
        payload: { resealedShare, approval },
      }),
    )
    return recoveryIdentityCheck(mine.share as HeldRecoveryShare)
  } finally {
    identity.dispose()
  }
}

/** The text and words again, for a person who has answered and needs to read them out. */
export const identityCheckOf = (ownerAccountId: string): IdentityCheckToRead | undefined => {
  const mine = trustedLocal().held?.find((entry) => entry.share.accountId === ownerAccountId)
  return mine && recoveryIdentityCheck(mine.share as HeldRecoveryShare)
}

export const stopRequest = async (requestId: string): Promise<void> => {
  await ensureSession()
  await api((c) => c.socialRecovery.cancel({ params: { requestId: asRequest(requestId) } }))
}

// --- The keeper's own phones: someone asked to get in ------------------------------------------

export type OwnRequest = {
  id: string
  createdAt: number
  releaseAfter: number
  ownerConfirmed: boolean
  responses: number
  needed: number
  requestPk: Uint8Array
  setId: string
}

type Requests = Awaited<ReturnType<typeof requestsNow>>

const requestsNow = () => api((c) => c.socialRecovery.requests())

const ownOf = (requests: Requests): OwnRequest[] =>
  requests.flatMap((request) =>
    request.role === 'owner'
      ? [
          {
            id: request.id,
            createdAt: request.createdAt,
            releaseAfter: request.releaseAfter,
            ownerConfirmed: request.ownerConfirmed,
            responses: request.responses,
            needed: request.needed,
            requestPk: request.requestPk,
            setId: request.setId,
          },
        ]
      : [],
  )

/** "Yes, it was me": every trusted person's phone may answer without waiting. */
export const itWasMe = async (request: OwnRequest): Promise<void> => {
  await init()
  await ensureSession()
  const identity = myIdentity()
  try {
    const approval = signOwnerApproval(identity, {
      accountId: signer().accountId,
      setId: request.setId,
      requestPublicKey: request.requestPk,
    })
    await api((c) =>
      c.socialRecovery.confirm({
        params: { requestId: asRequest(request.id) },
        payload: { approval },
      }),
    )
  } finally {
    identity.dispose()
  }
}

export const stopOwnRequest = stopRequest

export type Notices = { own: OwnRequest[]; helping: { id: string; ownerName: string }[] }

/**
 * What the banner shows: a request to get into this account, and requests for help from people
 * this phone holds a share for. Takes new shares first, so that a set made later is accepted.
 */
export const pendingNotices = async (): Promise<Notices> => {
  // An account the server does not know has nothing to ask it.
  const row = await accountRow()
  if (!row?.password?.onServer && !row?.passkey?.onServer) return { own: [], helping: [] }
  await ensureSession()
  const local = trustedLocal()
  const waiting = Object.keys(local.owners ?? {}).some(
    (id) => !(local.held ?? []).some((entry) => entry.share.accountId === id),
  )
  if (waiting || (local.held ?? []).length > 0) await syncShares()
  const requests = await requestsNow()
  const held = trustedLocal().held ?? []
  return {
    own: ownOf(requests),
    helping: requests.flatMap((request) => {
      if (request.role !== 'trustee' || request.answered) return []
      const mine = held.find((entry) => entry.share.accountId === request.accountId)
      return mine && mine.share.setId === request.setId
        ? [{ id: request.id, ownerName: mine.ownerName }]
        : []
    }),
  }
}

// --- The new phone ------------------------------------------------------------------------------

const KEY = 'tawi-recovery-request'

type Saved = { id: string; secret: string; accountId?: string }

const saved = (): Saved | undefined => {
  try {
    const text = localStorage.getItem(KEY)
    return text ? (JSON.parse(text) as Saved) : undefined
  } catch {
    return undefined
  }
}

const remember = (value: Saved | undefined): void => {
  try {
    if (value) localStorage.setItem(KEY, JSON.stringify(value))
    else localStorage.removeItem(KEY)
  } catch {
    // Without storage the request cannot outlast this page.
  }
}

let live: { request: RecoveryRequest; id: string } | undefined

const current = async (): Promise<{ request: RecoveryRequest; id: string } | undefined> => {
  if (live) return live
  const kept = saved()
  if (!kept) return undefined
  await init()
  live = { request: recoveryRequestFromSecret(fromB64url(kept.secret)), id: kept.id }
  return live
}

export const hasRequest = (): boolean => saved() !== undefined

/** Starts asking: the words to read to two trusted people. */
export const startRequest = async (account: string): Promise<string[]> => {
  await init()
  const request = createRecoveryRequest()
  const login = account.trim()
  const payload =
    login.includes('@') || /^[+\d][\d\s-]*$/.test(login)
      ? { login }
      : { accountId: asAccount(login) }
  const proofHash = await recoveryRequestProofHash(request)
  const created = await api((c) =>
    c.socialRecovery.requestCreate({
      payload: { account: payload, requestPk: request.publicKey, proofHash },
    }),
  )
  live = { request, id: created.id }
  remember({
    id: created.id,
    secret: b64url(recoveryRequestSecret(request)),
    ...('accountId' in payload ? { accountId: payload.accountId } : {}),
  })
  return recoveryRequestWords(request.publicKey)
}

export const requestWords = async (): Promise<string[] | undefined> => {
  const open = await current()
  return open && recoveryRequestWords(open.request.publicKey)
}

export type Waiting =
  | {
      status: 'waiting'
      responses: number
      needed: number
      releaseAfter: number
      ownerConfirmed: boolean
    }
  | { status: 'cancelled' | 'expired' | 'completed' }
  | { status: 'ready'; collected: Collected }

export type Collected = {
  accountId: string
  keyBundle: Uint8Array
  wrappedUmk: Uint8Array
  resealedShares: Uint8Array[]
}

export const collectRequest = async (): Promise<Waiting | undefined> => {
  const open = await current()
  if (!open) return undefined
  const answer = await api((c) =>
    c.socialRecovery.collect({
      params: { requestId: asRequest(open.id) },
      payload: { proof: recoveryRequestProof(open.request) },
    }),
  )
  if (answer.status === 'ready') {
    return {
      status: 'ready',
      collected: {
        accountId: answer.accountId,
        keyBundle: answer.keyBundle,
        wrappedUmk: answer.wrappedUmk,
        resealedShares: [...answer.resealedShares],
      },
    }
  }
  if (answer.status !== 'waiting') {
    remember(undefined)
    live = undefined
  }
  return answer
}

export const giveUpRequest = (): void => {
  remember(undefined)
  live = undefined
}

/** One check code a trusted person read out: the text, or the eight words. */
export const readCheck = (text: string): IdentityCheck => {
  const trimmed = text.trim()
  try {
    return identityCheckFromText(trimmed)
  } catch {
    return identityCheckFromWords(trimmed)
  }
}

/**
 * Two check codes from two people, and the shares are combined. This phone then becomes the
 * account's new phone, and the old set is deleted so that its shares stop working.
 */
export const comeBack = async (
  collected: Collected,
  checks: IdentityCheck[],
  lock: LockChoice,
): Promise<void> => {
  const open = await current()
  if (!open) throw new Error('gone')
  const recovered = await combineRecoveryShares(open.request, {
    accountId: collected.accountId,
    identityChecks: checks,
    resealedShares: collected.resealedShares,
    wrappedUmk: collected.wrappedUmk,
    keyBundle: collected.keyBundle,
  })
  const { userMasterKey, identity, previous } = recovered
  identity.dispose()
  for (const old of previous) old.dispose()
  await finishArrival(
    { accountId: collected.accountId, umk: userMasterKey, keyBundle: collected.keyBundle },
    lock,
  )
  noteRecovered()
  // Their old shares must stop working: the set is removed with this request as proof.
  await api((c) =>
    c.socialRecovery.removeSocial({
      payload: {
        proof: {
          method: 'recovery-request',
          requestId: asRequest(open.id),
          proof: recoveryRequestProof(open.request),
        },
      },
    }),
  )
  open.request.dispose()
  remember(undefined)
  live = undefined
}

// --- The Home prompt ----------------------------------------------------------------------------

/** Hidden for a week from today. */
export const hidePrompt = (): void =>
  keep((current) => ({ ...current, promptHiddenUntil: Date.now() + WEEK_MS }))

export const promptHidden = (): boolean => (trustedLocal().promptHiddenUntil ?? 0) > Date.now()

export const noteRecovered = (): void => keep((current) => ({ ...current, justRecovered: true }))
export const clearRecovered = (): void => keep((current) => ({ ...current, justRecovered: false }))

export const explainTrusted = (error: unknown): string | undefined => {
  const code = (error as { code?: string })?.code
  const tag = refusal(error)
  if (code === 'too-early') return 'Not yet. This phone waits the time shown, then you can answer.'
  if (code === 'mismatch') return 'Those do not match. Ask them to read the words again.'
  if (code === 'stale') return 'This is an older set of keys than the one this phone already holds.'
  if (code === 'bad-signature') return 'Those numbers do not match. Check them with the person.'
  if ((error as Error)?.message === 'check') {
    return 'Type the eight words each person read you, one set in each box.'
  }
  if ((error as Error)?.message === 'gone') return 'This request has ended.'
  if (tag === 'Forbidden') return 'That did not work. Check your password or passkey and try again.'
  if (tag === 'NotFound') return 'This link does not work. It may be used, old or mistyped.'
  return undefined
}
