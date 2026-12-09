import { Result, Schema, Struct } from 'effect'
import {
  addParentLink,
  addPerson,
  addSameAsLink,
  addUnion,
  editParentLink,
  editPerson,
  editUnion,
  removeRecord,
  type CommandResult,
} from './commands'
import {
  AccountId,
  IdString,
  IsoInstant,
  MediaId,
  ParentLinkId,
  PersonId,
  SuggestionId,
  UnionId,
} from './ids'
import {
  ParentLink,
  MemberRole,
  ParentLinkPatch,
  Person,
  PersonPatch,
  RecordKind,
  SameAsLink,
  Union,
  UnionPatch,
  type TreeState,
} from './records'
import type { RuleViolation } from './rules'

/**
 * Where a suggestion came from (brief 11). 'relative' is any member's suggested edit (a viewer's
 * correction, a relative adding a branch). 'match' comes from on-device matching, 'same-as' from
 * a same-person proposal, 'import' from a file. 'form' is a relative with no account answering a
 * keeper's link; the keeper proposes it. 'voice' is reserved and refused in the MVP.
 */
export const SuggestionSource = Schema.Literals([
  'relative',
  'match',
  'same-as',
  'import',
  'form',
  'voice',
])
export type SuggestionSource = typeof SuggestionSource.Type

export const ENABLED_SUGGESTION_SOURCES: ReadonlySet<SuggestionSource> = new Set([
  'relative',
  'match',
  'same-as',
  'import',
  'form',
])

/** An answer to a form is written by anyone holding the link, so it may only add. */
const FORM_OPS: ReadonlySet<Change['op']> = new Set(['addPerson', 'addUnion', 'addParentLink'])

const PersonDraft = Person.mapFields(Struct.omit(['createdBy', 'createdAt']))
/** One typed command inside a suggestion. Drafts carry their final ids. */
export const Change = Schema.Union([
  Schema.Struct({ op: Schema.Literal('addPerson'), draft: PersonDraft }),
  Schema.Struct({ op: Schema.Literal('editPerson'), id: PersonId, patch: PersonPatch }),
  Schema.Struct({ op: Schema.Literal('addUnion'), draft: Union }),
  Schema.Struct({ op: Schema.Literal('editUnion'), id: UnionId, patch: UnionPatch }),
  Schema.Struct({ op: Schema.Literal('addParentLink'), draft: ParentLink }),
  Schema.Struct({ op: Schema.Literal('editParentLink'), id: ParentLinkId, patch: ParentLinkPatch }),
  Schema.Struct({ op: Schema.Literal('removeRecord'), kind: RecordKind, id: IdString }),
  Schema.Struct({
    op: Schema.Literal('addSameAsLink'),
    draft: SameAsLink.mapFields(Struct.omit(['approvedBy', 'approvedAt'])),
  }),
])
export type Change = typeof Change.Type

export const Evidence = Schema.Struct({
  /** The name a relative typed for themselves on a form. Nothing checks who they are. */
  name: Schema.optionalKey(Schema.String),
  text: Schema.optionalKey(Schema.String),
  mediaIds: Schema.optionalKey(Schema.Array(MediaId)),
})
export type Evidence = typeof Evidence.Type

export const Suggestion = Schema.Struct({
  type: Schema.Literal('suggestion'),
  id: SuggestionId,
  source: SuggestionSource,
  proposedBy: AccountId,
  createdAt: IsoInstant,
  /** Immutable once posted. To change them, post a new suggestion that supersedes this one. */
  changes: Schema.Array(Change),
  evidence: Schema.optionalKey(Evidence),
  supersedes: Schema.optionalKey(SuggestionId),
})
export type Suggestion = typeof Suggestion.Type

export const ReviewOutcome = Schema.Literals(['applied', 'partly-applied', 'rejected'])
export type ReviewOutcome = typeof ReviewOutcome.Type

export const ReviewRecord = Schema.Struct({
  type: Schema.Literal('review'),
  suggestionId: SuggestionId,
  by: AccountId,
  at: IsoInstant,
  outcome: ReviewOutcome,
  appliedChangeIndexes: Schema.Array(Schema.Int),
  comment: Schema.optionalKey(Schema.String),
})
export type ReviewRecord = typeof ReviewRecord.Type

export const WithdrawRecord = Schema.Struct({
  type: Schema.Literal('withdraw'),
  suggestionId: SuggestionId,
  by: AccountId,
  at: IsoInstant,
})
export type WithdrawRecord = typeof WithdrawRecord.Type

/** One item of a tree's inbox stream (data-schema §2.5). */
export const InboxItem = Schema.Union([Suggestion, ReviewRecord, WithdrawRecord])
export type InboxItem = typeof InboxItem.Type

export type SuggestionStatus =
  | 'pending'
  | 'applied'
  | 'partly-applied'
  | 'rejected'
  | 'withdrawn'
  | 'superseded'

export type SuggestionError =
  | { code: 'source-not-enabled'; source: SuggestionSource }
  | { code: 'no-changes' }
  | { code: 'change-not-allowed'; op: Change['op'] }
  | { code: 'bad-answer' }
  | { code: 'not-allowed'; reason: 'needs-editor' | 'needs-proposer' | 'not-a-member' }
  | { code: 'already-decided'; status: SuggestionStatus }
  | { code: 'bad-change-index'; index: number }

export interface ProposeInput {
  id: SuggestionId
  source: SuggestionSource
  proposedBy: AccountId
  proposerRole: MemberRole | undefined
  createdAt: IsoInstant
  changes: readonly Change[]
  evidence?: Evidence
  supersedes?: SuggestionId
}

const mayKeep = (role: MemberRole | undefined) => role === 'owner' || role === 'editor'

/**
 * Step 1, Propose: any member (viewer or above) may post a suggestion to the inbox. One from a
 * form needs an owner or editor.
 */
export const proposeSuggestion = (
  input: ProposeInput,
): Result.Result<Suggestion, SuggestionError> => {
  if (!ENABLED_SUGGESTION_SOURCES.has(input.source)) {
    return Result.fail({ code: 'source-not-enabled', source: input.source })
  }
  if (input.proposerRole === undefined)
    return Result.fail({ code: 'not-allowed', reason: 'not-a-member' })
  if (input.changes.length === 0) return Result.fail({ code: 'no-changes' })
  if (input.source === 'form') {
    if (!mayKeep(input.proposerRole))
      return Result.fail({ code: 'not-allowed', reason: 'needs-editor' })
    const refused = input.changes.find((change) => !FORM_OPS.has(change.op))
    if (refused) return Result.fail({ code: 'change-not-allowed', op: refused.op })
  }
  return Result.succeed({
    type: 'suggestion',
    id: input.id,
    source: input.source,
    proposedBy: input.proposedBy,
    createdAt: input.createdAt,
    changes: input.changes,
    ...(input.evidence ? { evidence: input.evidence } : {}),
    ...(input.supersedes ? { supersedes: input.supersedes } : {}),
  })
}

export interface SuggestionView {
  suggestion: Suggestion
  status: SuggestionStatus
  review?: ReviewRecord
}

/** An inbox item as it arrived: not yet decoded, with the account whose device signed it. */
export interface SignedInboxItem {
  item: unknown
  signer: string
}

const decodeInboxItem = Schema.decodeUnknownResult(InboxItem)

/**
 * Derives every suggestion's status from the inbox stream, in stream order. The first valid
 * review or withdrawal decides (brief 13); later ones are ignored. `roleAt` answers whether the
 * author of a review held owner or editor rights, so forged reviews by viewers do not count.
 * An item that does not decode, or that names an account other than its signer in `proposedBy`
 * or `by`, is ignored. So is a 'form' suggestion by a viewer, or one that does more than add.
 */
export const foldInbox = (
  entries: readonly SignedInboxItem[],
  roleAt: (account: AccountId, at: IsoInstant) => MemberRole | undefined,
): Map<SuggestionId, SuggestionView> => {
  const views = new Map<SuggestionId, SuggestionView>()
  for (const entry of entries) {
    const decoded = decodeInboxItem(entry.item)
    if (Result.isFailure(decoded)) continue
    const item = decoded.success
    if ((item.type === 'suggestion' ? item.proposedBy : item.by) !== entry.signer) continue
    if (item.type === 'suggestion') {
      if (
        item.source === 'form' &&
        (!mayKeep(roleAt(item.proposedBy, item.createdAt)) ||
          item.changes.some((change) => !FORM_OPS.has(change.op)))
      )
        continue
      if (!views.has(item.id)) views.set(item.id, { suggestion: item, status: 'pending' })
      continue
    }
    const view = views.get(item.suggestionId)
    if (!view || view.status !== 'pending') continue
    if (item.type === 'withdraw') {
      if (item.by === view.suggestion.proposedBy) view.status = 'withdrawn'
      continue
    }
    const role = roleAt(item.by, item.at)
    if (role !== 'owner' && role !== 'editor') continue
    view.status = item.outcome
    view.review = item
  }
  for (const view of views.values()) {
    const replaced = view.suggestion.supersedes
    const old = replaced ? views.get(replaced) : undefined
    if (
      old &&
      old.status === 'pending' &&
      old.suggestion.proposedBy === view.suggestion.proposedBy
    ) {
      old.status = 'superseded'
    }
  }
  return views
}

/** Turns one change into the ordinary command; the same hard rules apply as for direct edits. */
export const applyChange = (
  state: TreeState,
  change: Change,
  ctx: { by: AccountId; at: IsoInstant },
): CommandResult => {
  switch (change.op) {
    case 'addPerson':
      return addPerson(state, { ...change.draft, createdBy: ctx.by, createdAt: ctx.at })
    case 'editPerson':
      return editPerson(state, change.id, change.patch)
    case 'addUnion':
      return addUnion(state, change.draft)
    case 'editUnion':
      return editUnion(state, change.id, change.patch)
    case 'addParentLink':
      return addParentLink(state, change.draft)
    case 'editParentLink':
      return editParentLink(state, change.id, change.patch)
    case 'removeRecord':
      return removeRecord(state, change.kind, change.id, { by: ctx.by, at: ctx.at })
    case 'addSameAsLink':
      return addSameAsLink(state, { ...change.draft, approvedBy: ctx.by, approvedAt: ctx.at })
  }
}

/**
 * Suggested people the reviewer says are already in the tree: the suggested id, then the id of the
 * person there. Only a reviewer can say so; a name that matches never does.
 */
export type SamePeople = ReadonlyMap<PersonId, PersonId>

/**
 * The people who cannot come in because a parent suggested along with them is left out, each with
 * that parent. Adding them alone would put them in the tree outside their house. Someone who is in
 * the tree already is never held back.
 */
export const heldBack = (
  changes: readonly Change[],
  leftOut: ReadonlySet<PersonId>,
  same: SamePeople = new Map(),
): Map<PersonId, PersonId> => {
  const suggested = new Set(
    changes.flatMap((change) =>
      change.op === 'addPerson' && !same.has(change.draft.id) ? [change.draft.id] : [],
    ),
  )
  const held = new Map<PersonId, PersonId>()
  const out = (id: PersonId) => leftOut.has(id) || held.has(id)
  let before: number
  do {
    before = held.size
    for (const change of changes) {
      if (change.op !== 'addParentLink') continue
      const { childId, parentId } = change.draft
      if (suggested.has(childId) && !out(childId) && out(parentId)) held.set(childId, parentId)
    }
  } while (held.size > before)
  return held
}

const peopleIn = (change: Change): PersonId[] => {
  if (change.op === 'addPerson') return [change.draft.id]
  if (change.op === 'addUnion') return [change.draft.partnerA, change.draft.partnerB]
  if (change.op === 'addParentLink') return [change.draft.childId, change.draft.parentId]
  return []
}

/** The accepted changes of a form answer, less everything about a person who is not coming in. */
const whole = (
  changes: readonly Change[],
  accepted: readonly number[],
  same: SamePeople | undefined,
): number[] => {
  const leftOut = new Set(
    changes.flatMap((change, index) =>
      change.op === 'addPerson' && !accepted.includes(index) ? [change.draft.id] : [],
    ),
  )
  const out = new Set([...leftOut, ...heldBack(changes, leftOut, same).keys()])
  return accepted.filter((index) => !peopleIn(changes[index]!).some((id) => out.has(id)))
}

/**
 * A change rewritten to be about the people already in the tree, or nothing when the tree already
 * holds what it would add. `houses` collects each suggested union that turns out to exist, so the
 * children suggested in it join the existing one.
 */
const aboutExisting = (
  state: TreeState,
  change: Change,
  same: SamePeople,
  houses: Map<UnionId, UnionId>,
): Change | undefined => {
  const now = (id: PersonId) => same.get(id) ?? id
  if (change.op === 'addPerson') return same.has(change.draft.id) ? undefined : change
  if (change.op === 'addUnion') {
    const draft = {
      ...change.draft,
      partnerA: now(change.draft.partnerA),
      partnerB: now(change.draft.partnerB),
    }
    const there = Object.values(state.unions).find(
      (union) =>
        !union.removed &&
        ((union.partnerA === draft.partnerA && union.partnerB === draft.partnerB) ||
          (union.partnerA === draft.partnerB && union.partnerB === draft.partnerA)),
    )
    if (!there) return { ...change, draft }
    houses.set(draft.id, there.id)
    return undefined
  }
  if (change.op === 'addParentLink') {
    const { unionId } = change.draft
    const draft = {
      ...change.draft,
      childId: now(change.draft.childId),
      parentId: now(change.draft.parentId),
      ...(unionId ? { unionId: houses.get(unionId) ?? unionId } : {}),
    }
    const there = Object.values(state.parentLinks).some(
      (link) =>
        !link.removed &&
        link.childId === draft.childId &&
        link.parentId === draft.parentId &&
        link.type === draft.type,
    )
    return there ? undefined : { ...change, draft }
  }
  return change
}

export interface ReviewDecision {
  reviewer: AccountId
  reviewerRole: MemberRole | undefined
  at: IsoInstant
  /** Indexes of the changes the editor accepts. Empty means reject. */
  accept: readonly number[]
  /** "Edit then accept": the editor's corrected version of an accepted change, by index. */
  edits?: Readonly<Record<number, Change>>
  /**
   * "Is this the same person?" answered yes. They are not added again; their unions and parent
   * links go to the person already there, less any the tree already has.
   */
  same?: SamePeople
  comment?: string
}

export interface AppliedReview {
  state: TreeState
  review: ReviewRecord
  /** Accepted changes that broke a hard rule when applied; they are left out. */
  failed: { index: number; violations: RuleViolation[] }[]
}

/**
 * Steps 2 and 3, Review and Apply. The editor's client runs the accepted changes in order as
 * ordinary commands, so the document update is the editor's. A change that breaks a hard rule
 * is skipped and reported, and the outcome becomes 'partly-applied'. In a form answer, leaving a
 * person out also leaves out their links and the children suggested under them. An accepted
 * change the tree already holds, because of `same`, counts as applied.
 */
export const reviewSuggestion = (
  state: TreeState,
  view: SuggestionView,
  decision: ReviewDecision,
): Result.Result<AppliedReview, SuggestionError> => {
  if (decision.reviewerRole !== 'owner' && decision.reviewerRole !== 'editor') {
    return Result.fail({ code: 'not-allowed', reason: 'needs-editor' })
  }
  if (view.status !== 'pending')
    return Result.fail({ code: 'already-decided', status: view.status })
  const { changes } = view.suggestion
  const accepted = [...new Set(decision.accept)].sort((a, b) => a - b)
  const bad = accepted.find((i) => !Number.isInteger(i) || i < 0 || i >= changes.length)
  if (bad !== undefined) return Result.fail({ code: 'bad-change-index', index: bad })

  let current = state
  const applied: number[] = []
  const failed: AppliedReview['failed'] = []
  const houses = new Map<UnionId, UnionId>()
  const wanted =
    view.suggestion.source === 'form' ? whole(changes, accepted, decision.same) : accepted
  for (const index of wanted) {
    let change = decision.edits?.[index] ?? changes[index]
    if (!change) continue
    if (decision.same?.size) {
      change = aboutExisting(current, change, decision.same, houses)
      if (!change) {
        applied.push(index)
        continue
      }
    }
    const result = applyChange(current, change, { by: decision.reviewer, at: decision.at })
    if (Result.isSuccess(result)) {
      current = result.success
      applied.push(index)
    } else {
      failed.push({ index, violations: result.failure })
    }
  }
  const outcome: ReviewOutcome =
    applied.length === 0
      ? 'rejected'
      : applied.length === changes.length
        ? 'applied'
        : 'partly-applied'
  const review: ReviewRecord = {
    type: 'review',
    suggestionId: view.suggestion.id,
    by: decision.reviewer,
    at: decision.at,
    outcome,
    appliedChangeIndexes: applied,
    ...(decision.comment === undefined ? {} : { comment: decision.comment }),
  }
  return Result.succeed({ state: current, review, failed })
}

/** Only the proposer may withdraw, and only while the suggestion is pending. */
export const withdrawSuggestion = (
  view: SuggestionView,
  by: AccountId,
  at: IsoInstant,
): Result.Result<WithdrawRecord, SuggestionError> => {
  if (by !== view.suggestion.proposedBy)
    return Result.fail({ code: 'not-allowed', reason: 'needs-proposer' })
  if (view.status !== 'pending')
    return Result.fail({ code: 'already-decided', status: view.status })
  return Result.succeed({ type: 'withdraw', suggestionId: view.suggestion.id, by, at })
}
