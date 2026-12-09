/** What the person does on the cross-family screens: refresh, propose, answer, decline, forget. */
import { refKeysOf, sealRemoteRef } from '@tawi/crypto'
import {
  addSameAsLink,
  answerSide,
  confirmSameAs,
  foldInbox,
  keepPrivately,
  markNotSame,
  newId,
  postSide,
  proposalFor,
  proposeSuggestion,
  putProposal,
  reviewSuggestion,
  removeProposal,
  sameAsLinkFor,
  type AccountId,
  type PersonRef,
  type SameAsProposal,
  type Side,
  type SignedInboxItem,
  type SuggestionId,
  type SuggestionView,
  type TreeId,
} from '@tawi/domain'
import type { MatchCandidate } from '@tawi/search'
import { readTree } from '@tawi/sync'
import type { InboxEntry } from '@tawi/sync/engine'
import { Result } from 'effect'
import { signer } from '../account/account'
import type { HeldFamily } from '../data/tree-repo'
import { decodeRecord, encodeRecord } from '../data/sync-codec'
import { createSyncStore } from '../data/sync-store'
import { engine } from '../sharing/live'
import { change, currentState, db, deviceRecord, familyVault } from '../state/family'
import { withOtherFamily, type OtherFamily } from './other-family'
import {
  changeVault,
  loadSnapshotOf,
  openTreeId,
  saveSnapshot,
  searchMatches,
  setLinkEvidence,
  setOpenRefKeys,
  vaultDoc,
} from './state'

const now = (): string => new Date().toISOString()
const me = (): AccountId => signer().accountId as AccountId

export type Role = 'owner' | 'editor' | 'viewer'

/** This account's role in the open family. A family that was never shared has one owner: you. */
export const roleInOpenFamily = async (): Promise<Role> => {
  if (!deviceRecord()?.shared) return 'owner'
  const running = await engine()
  return running.membership.current().view.member(me())?.role ?? 'viewer'
}

export const decodeInbox = (entries: readonly InboxEntry[]): SignedInboxItem[] =>
  entries.flatMap(({ body, accountId }) => {
    try {
      return [{ item: decodeRecord<unknown>(body), signer: accountId }]
    } catch {
      return []
    }
  })

const inboxOf = async (treeId: string): Promise<SignedInboxItem[]> => {
  const stored = await createSyncStore(db, familyVault(), treeId).load()
  return decodeInbox(stored.inbox.filter((e) => !e.details))
}

/** Remembers the open family as last seen, so it can be read from another family's phone view. */
export const snapshotOpenFamily = async (state = currentState()): Promise<void> => {
  const treeId = openTreeId()
  if (!treeId) return
  const shared = deviceRecord()?.shared === true
  let refKeys: [number, Uint8Array][] = []
  if (shared) {
    const running = await engine()
    const keys = refKeysOf(running.membership.current().keys)
    setOpenRefKeys(keys)
    refKeys = [...keys]
  }
  await saveSnapshot({
    treeId,
    title: state.meta.title,
    shared,
    state,
    refKeys,
    savedAt: now(),
  })
}

/** Reads another family afresh from the server. Its people, its links and what it said to us. */
export const refreshFamily = async (treeId: string): Promise<void> => {
  const held = deviceRecord()?.others?.find((o) => o.treeId === treeId)
  if (!held?.shared) return
  await withOtherFamily(treeId, async (other) => {
    roleCache.set(
      treeId,
      new Map(
        other.membership
          .current()
          .view.members()
          .map((m) => [m.accountId, m.role]),
      ),
    )
    const state = readTree(other.replica.docs).state
    await saveSnapshot({
      treeId: treeId as TreeId,
      title: state.meta.title,
      shared: true,
      state,
      refKeys: [...refKeysOf(other.membership.current().keys)],
      savedAt: now(),
    })
  })
  await learnOutcomes(await inboxOf(treeId), (account) => withRole(treeId, account))
  searchMatches()
}

/** Roles as of the last time the membership log was read on this phone. */
const roleCache = new Map<string, Map<string, Role>>()
const withRole = (treeId: string, account: string): Role | undefined =>
  roleCache.get(treeId)?.get(account)

/** What each of my proposals did in `treeId`, read from that family's inbox. */
const learnOutcomes = async (
  items: SignedInboxItem[],
  roleAt: (account: string) => Role | undefined,
): Promise<void> => {
  const views = foldInbox(items, (account) => roleAt(account))
  await changeVault((vault) => {
    let next = vault
    for (const view of views.values()) {
      if (view.suggestion.source !== 'same-as' || view.suggestion.proposedBy !== me()) continue
      for (const proposal of Object.values(vault.proposals)) {
        for (const side of ['A', 'B'] as const) {
          const state = proposal.sides[side]
          if (state.suggestionId !== view.suggestion.id || state.status !== 'pending') continue
          if (view.status !== 'applied' && view.status !== 'rejected') continue
          const answered = answerSide(
            next.proposals[proposal.id] ?? proposal,
            side,
            view.status === 'applied' ? 'approved' : 'rejected',
            (view.review?.by ?? me()) as AccountId,
            view.review?.at ?? now(),
          )
          if (Result.isSuccess(answered)) {
            next = { ...next, proposals: { ...next.proposals, [proposal.id]: answered.success } }
          }
        }
      }
    }
    return next
  })
}

/** Reads the open family's inbox for the answers to my proposals, and remembers who may review. */
export const learnFromOpenFamily = async (): Promise<void> => {
  const treeId = openTreeId()
  if (!treeId) return
  const roles = new Map<string, Role>()
  if (deviceRecord()?.shared) {
    const running = await engine()
    for (const member of running.membership.current().view.members()) {
      roles.set(member.accountId, member.role)
    }
  } else {
    roles.set(me(), 'owner')
  }
  roleCache.set(treeId, roles)
  await learnOutcomes(await inboxOf(treeId), (account) => roles.get(account))
}

export type Waiting = { view: SuggestionView; id: SuggestionId }

/** Same-person proposals sent to the open family that no editor has answered yet. */
export const waitingForMe = async (): Promise<SuggestionView[]> => {
  const treeId = openTreeId()
  if (!treeId || !deviceRecord()?.shared) return []
  const running = await engine()
  const items = await inboxOf(treeId)
  const views = foldInbox(
    items,
    (account) => running.membership.current().view.member(account)?.role,
  )
  return [...views.values()].filter(
    (v) => v.status === 'pending' && v.suggestion.source === 'same-as',
  )
}

const draftOf = (view: SuggestionView) => {
  const change = view.suggestion.changes[0]
  return change?.op === 'addSameAsLink' ? change.draft : undefined
}
export { draftOf }

/** An editor says yes or no. Yes writes the link into the open family; both answers are posted. */
export const answerProposal = async (
  view: SuggestionView,
  answer: 'yes' | 'no',
): Promise<'done' | 'refused'> => {
  const running = await engine()
  const role = running.membership.current().view.member(me())?.role
  const decision = {
    reviewer: me(),
    reviewerRole: role,
    at: now(),
    accept: answer === 'yes' ? [0] : [],
  }
  const checked = reviewSuggestion(currentState(), view, decision)
  if (Result.isFailure(checked)) return 'refused'
  if (answer === 'yes') {
    const written = change('Linked to a person in another family.', (state) => {
      const applied = reviewSuggestion(state, view, decision)
      return Result.isSuccess(applied) ? Result.succeed(applied.success.state) : Result.fail([])
    })
    if (Result.isFailure(written)) return 'refused'
  }
  await running.replica.sendInbox(encodeRecord(checked.success.review))
  return 'done'
}

export type ProposeResult = 'proposed' | 'needs-sharing' | 'refused'

/**
 * "Same person": the link goes into the vault, private. The open family's side is approved at once
 * by an editor, or posted to its inbox by a viewer. The other family's side is always posted to
 * its inbox, for one of its editors to answer.
 */
export const proposeLink = async (input: {
  mine: PersonRef
  theirs: PersonRef
  candidate?: Pick<MatchCandidate, 'score' | 'features'>
  trimTheirs?: { birth?: boolean; parents?: boolean }
}): Promise<ProposeResult> => {
  const treeId = openTreeId()
  if (!treeId || !deviceRecord()?.shared) return 'needs-sharing'
  const snapshot = await loadSnapshotOf(input.theirs.treeId)
  if (!snapshot?.shared) return 'refused'
  const mine = await engine()
  const role = await roleInOpenFamily()

  const result = await withOtherFamily(input.theirs.treeId, async (other: OtherFamily) => {
    const proposed = confirmSameAs({
      id: newId('sameAsProposal'),
      a: { ref: input.mine, tree: currentState() },
      b: { ref: input.theirs, tree: readTree(other.replica.docs).state },
      proposedBy: me(),
      createdAt: now(),
      basis: {
        score: input.candidate?.score ?? 0,
        features: (input.candidate?.features ?? []).map((f) => ({
          name: f.name,
          weight: f.weight,
        })),
      },
      ...(input.trimTheirs ? { trim: { toA: input.trimTheirs } } : {}),
    })
    if (Result.isFailure(proposed)) return 'refused' as const
    let proposal: SameAsProposal = proposed.success
    const sealedToTheirs = sealRemoteRef(
      other.membership.current().keys,
      { treeId: input.theirs.treeId, personId: input.theirs.personId },
      treeId,
    )
    const sealedToMine = sealRemoteRef(
      mine.membership.current().keys,
      { treeId, personId: input.mine.personId },
      input.theirs.treeId,
    )

    const answer = (next: ReturnType<typeof postSide>) => {
      if (Result.isSuccess(next)) proposal = next.success
    }

    // My side: the open family.
    const mineId = newId('suggestion')
    if (role === 'owner' || role === 'editor') {
      const link = sameAsLinkFor(proposal, 'A', {
        id: newId('sameAs'),
        sealedRemote: sealedToTheirs,
        approvedBy: me(),
        approvedAt: now(),
      })
      const written = change('Linked to a person in another family.', (state) =>
        addSameAsLink(state, link),
      )
      if (Result.isFailure(written)) return 'refused' as const
      answer(postSide(proposal, 'A', mineId))
      answer(answerSide(proposal, 'A', 'approved', me(), now()))
    } else {
      const {
        approvedBy: _by,
        approvedAt: _at,
        ...draft
      } = sameAsLinkFor(proposal, 'A', {
        id: newId('sameAs'),
        sealedRemote: sealedToTheirs,
        approvedBy: me(),
        approvedAt: now(),
      })
      const posted = suggestionFor(mineId, role, [{ op: 'addSameAsLink', draft }])
      if (!posted) return 'refused' as const
      await mine.replica.sendInbox(encodeRecord(posted))
      answer(postSide(proposal, 'A', mineId))
    }

    // Their side: the other family's inbox.
    const theirsId = newId('suggestion')
    const {
      approvedBy: _b,
      approvedAt: _a,
      ...theirDraft
    } = sameAsLinkFor(proposal, 'B', {
      id: newId('sameAs'),
      sealedRemote: sealedToMine,
      approvedBy: me(),
      approvedAt: now(),
    })
    const theirRole = other.myRole()
    const posted = suggestionFor(theirsId, theirRole, [{ op: 'addSameAsLink', draft: theirDraft }])
    if (!posted) return 'refused' as const
    await other.replica.sendInbox(encodeRecord(posted))
    answer(postSide(proposal, 'B', theirsId))

    await changeVault((vault) => putProposal(vault, proposal))
    return 'proposed' as const
  })
  searchMatches()
  return result
}

const suggestionFor = (
  id: SuggestionId,
  proposerRole: Role | undefined,
  changes: Parameters<typeof proposeSuggestion>[0]['changes'],
) => {
  const made = proposeSuggestion({
    id,
    source: 'same-as',
    proposedBy: me(),
    proposerRole,
    createdAt: now(),
    changes,
  })
  return Result.isSuccess(made) ? made.success : undefined
}

/** "Not the same person": remembered in the vault, never suggested again. */
export const saySameNot = async (a: PersonRef, b: PersonRef): Promise<void> => {
  await changeVault((vault) => markNotSame(vault, a, b, now()))
  searchMatches()
}

/** Takes a proposal back from the vault. Links already written into a family stay until removed. */
export const forgetProposal = (proposal: SameAsProposal): Promise<void> =>
  changeVault((vault) => removeProposal(vault, proposal.id))

export const keepDeclined = (proposal: SameAsProposal): Promise<void> =>
  changeVault((vault) => putProposal(vault, keepPrivately(proposal)))

export const proposalBetween = (a: PersonRef, b: PersonRef) => proposalFor(vaultDoc(), a, b)

export const sideOf = (proposal: SameAsProposal, treeId: string): Side =>
  proposal.refA.treeId === treeId ? 'A' : 'B'

export { setLinkEvidence }

/**
 * Called before another family replaces the open one: keeps the open family readable, as
 * last seen. Returns the list of other families the device record should hold afterwards.
 */
export const holdOpenFamily = async (joining: string): Promise<HeldFamily[] | undefined> => {
  const record = deviceRecord()
  const treeId = record?.treeId
  const state = treeId ? currentState() : undefined
  const kept = (record?.others ?? []).filter((o) => o.treeId !== joining)
  if (!treeId || !state || treeId === joining) return kept
  if (!Object.values(state.persons).some((p) => !p.removed)) return kept
  await snapshotOpenFamily(state)
  return [
    ...kept.filter((o) => o.treeId !== treeId),
    { treeId, title: state.meta.title, shared: record?.shared === true },
  ]
}
