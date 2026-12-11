/**
 * What relatives sent back through "Ask for their side" links. A keeper's phone opens each answer
 * and posts it to the family's details inbox as a suggestion; an owner or editor accepts it there.
 * One with photos is posted only once the keeper who made the link, who alone can open them, has
 * decided on it.
 */
import { formSuggestionId, init, openFormAnswer, openFormPhoto } from '@tawi/crypto'
import {
  asId,
  encodeId,
  foldInbox,
  photosInAnswer,
  reviewSuggestion,
  setPortrait,
  suggestionFromAnswer,
  type AccountId,
  type AnswerPhoto,
  type CommandResult,
  type MediaAsset,
  type PersonId,
  type ReviewRecord,
  type SamePeople,
  type Suggestion,
  type SuggestionId,
  type SuggestionView,
} from '@tawi/domain'
import { Result } from 'effect'
import { ensureSession, signer } from '../account/account'
import { api } from '../account/api'
import { PHOTOS } from '../config'
import { decodeInbox } from '../cross/actions'
import { encodeRecord } from '../data/sync-codec'
import { createSyncStore } from '../data/sync-store'
import { explain, shortName } from '../data/words'
import type { Prepared } from '../photos/prepare'
import { change, currentDevice, currentState, db, familyVault } from '../state/family'
import { collected, keep, linksFor, markReviewed, release } from './drop-box'
import { engine } from './live'

/** A photo waiting on the server, with what opens it. */
export type SentPhoto = AnswerPhoto & { answerId: string; secret: string }

/** `photos` are there only when the drop box was reached. */
export type WaitingAnswer = SuggestionView & { photos: SentPhoto[] }

export type Answers = {
  /** In the family's inbox or on its way there, for this phone to accept or not. */
  waiting: WaitingAnswer[]
  /** Who sent the answers this account cannot post, because it may not see family details. */
  locked: string[]
  /** The ids of every answer the drop box sent this time. Absent if it was not asked or reached. */
  downloaded?: string[]
}

const me = (): AccountId => signer().accountId as AccountId

/** Posted here, and not yet back from the server. */
const posted = new Set<SuggestionId>()

/** The suggestions from forms in the inbox as this phone has stored it. */
const inInbox = async (): Promise<Map<SuggestionId, SuggestionView>> => {
  const { membership } = await engine()
  const stored = await createSyncStore(db, familyVault(), currentDevice()!.treeId!).load()
  const views = foldInbox(
    decodeInbox(stored.inbox),
    (account) => membership.current().view.member(account)?.role,
  )
  return new Map([...views].filter(([, view]) => view.suggestion.source === 'form'))
}

/**
 * What the server's drop box holds: which suggestion each answer is, and, opened, those not
 * `known` yet.
 */
const fromDropBox = async (known: ReadonlySet<SuggestionId>) => {
  const { membership } = await engine()
  await init()
  await ensureSession()
  const answers = await api((c) => c.forms.collect())
  const links = linksFor(answers)
  const onServer: {
    answerId: string
    suggestionId: SuggestionId
    photosFor: (suggestion: Suggestion) => SentPhoto[]
  }[] = []
  const held = new Set<SuggestionId>()
  const fresh = answers.flatMap(({ id: answerId, linkId, sealed }) => {
    const link = links.get(linkId)
    if (!link) return []
    // Anyone holding the link can send bytes that do not open, or an answer that is not one.
    // Such an answer is left out, and hides nothing else.
    try {
      const id = asId('suggestion', encodeId(formSuggestionId(link.secret, answerId)))
      const opened = known.has(id) && !PHOTOS ? undefined : openFormAnswer(link.secret, sealed)
      const photosFor = (suggestion: Suggestion) =>
        PHOTOS
          ? photosInAnswer(opened, suggestion, link.anchorId).map((photo) => ({
              ...photo,
              answerId,
              secret: link.secret,
            }))
          : []
      onServer.push({ answerId, suggestionId: id, photosFor })
      if (known.has(id)) return []
      const made = suggestionFromAnswer(opened, {
        id,
        proposedBy: me(),
        proposerRole: membership.current().view.member(me())?.role,
        createdAt: new Date().toISOString(),
        anchorId: link.anchorId,
      })
      if (Result.isSuccess(made)) {
        if (photosFor(made.success).length > 0) held.add(id)
        return [made.success]
      }
      console.warn(made.failure)
    } catch (error) {
      console.warn(error)
    }
    return []
  })
  return { onServer, fresh, held, downloaded: answers.map((answer) => answer.id) }
}

/** Waits a few seconds for the server to send back what was just posted. */
const arrival = async (ids: SuggestionId[]) => {
  let views = await inInbox()
  for (let tries = 0; tries < 10 && !ids.every((id) => views.has(id)); tries++) {
    await new Promise((resolve) => setTimeout(resolve, 300))
    views = await inInbox()
  }
  return views
}

const postReview = async (suggestion: Suggestion, review: ReviewRecord) => {
  const { replica } = await engine()
  if (collected().some((answer) => answer.suggestion.id === suggestion.id && answer.held)) {
    await replica.sendInbox(encodeRecord(suggestion), true)
  }
  await replica.sendInbox(encodeRecord(review), true)
  markReviewed(suggestion)
}

/**
 * Moves new answers into the inbox, and says what is waiting there or on its way. Without
 * `download`, only from what this phone already has.
 */
export const collectAnswers = async (download = true): Promise<Answers> => {
  const running = await engine()
  const member = () => running.membership.current().view.member(me())
  let views = await inInbox()
  let locked: string[] = []
  let onServer: Awaited<ReturnType<typeof fromDropBox>>['onServer'] = []
  let downloaded: string[] | undefined
  if (download) {
    try {
      const dropped = await fromDropBox(
        new Set([...views.keys(), ...collected().map((answer) => answer.suggestion.id)]),
      )
      onServer = dropped.onServer
      if (member()?.details) keep(dropped.fresh, dropped.held)
      else locked = dropped.fresh.map((suggestion) => suggestion.evidence!.name!)
      downloaded = dropped.downloaded
    } catch (error) {
      // Offline, or signed out: what was collected before can still be looked at.
      console.warn(error)
    }
  }
  try {
    const unsent = collected()
      .filter(({ reviewed, held }) => !reviewed && !held)
      .map(({ suggestion }) => suggestion)
      .filter(({ id }) => !views.has(id) && !posted.has(id))
    for (const suggestion of unsent) {
      await running.replica.sendInbox(encodeRecord(suggestion), true)
      posted.add(suggestion.id)
    }
    if (unsent.length > 0) views = await arrival(unsent.map((suggestion) => suggestion.id))
    for (const { suggestion, unsentReview } of collected()) {
      const status = views.get(suggestion.id)?.status ?? 'pending'
      if (unsentReview && status === 'pending') await postReview(suggestion, unsentReview)
    }
    const decided = new Set(
      collected()
        .filter(({ reviewed }) => reviewed)
        .map(({ suggestion }) => suggestion.id),
    )
    // The photos with an answer are only on the server, so it stays there until it is decided on.
    const done = onServer.filter(({ suggestionId, photosFor }) => {
      const view = views.get(suggestionId)
      if (view?.status !== 'pending' || decided.has(suggestionId)) return true
      return photosFor(view.suggestion).length === 0
    })
    await release(views, done)
  } catch (error) {
    console.warn(error)
  }
  const here = collected()
  const reviewed = new Set(
    here.filter((answer) => answer.reviewed).map((answer) => answer.suggestion.id),
  )
  const onTheWay: SuggestionView[] = here
    .filter(({ suggestion }) => !views.has(suggestion.id))
    .map(({ suggestion }) => ({ suggestion, status: 'pending' }))
  const photosOf = (suggestion: Suggestion) =>
    onServer.find(({ suggestionId }) => suggestionId === suggestion.id)?.photosFor(suggestion) ?? []
  const waiting = [...views.values(), ...onTheWay]
    .filter(({ suggestion: { id }, status }) => status === 'pending' && !reviewed.has(id))
    .map((view) => ({ ...view, photos: photosOf(view.suggestion) }))
  return { waiting, locked, downloaded }
}

/** Fails with `not-a-picture` if what was sent is not a photo Tawi can use. */
export const openSentPhoto = async ({
  answerId,
  id,
  hash,
  secret,
}: SentPhoto): Promise<Prepared> => {
  await ensureSession()
  const sealed = await api((c) => c.forms.photo({ params: { answerId, photoId: id } }))
  const { prepareReceived } = await import('../photos/received')
  try {
    return await prepareReceived(openFormPhoto(secret, sealed, hash))
  } catch (error) {
    console.warn(error)
    throw new Error('not-a-picture')
  }
}

/**
 * Adds the accepted changes to the family as one change, with one Undo; `false` turns the whole
 * suggestion down. The review is posted either way. `same` is who the reviewer says is in the
 * family already, and `portraits` are the photos accepted with it, already uploaded. If any accepted link breaks a rule, nothing changes, the suggestion stays
 * pending, and `reason` says why.
 */
export const answerSuggestion = async (
  view: SuggestionView,
  accept: readonly number[] | false,
  message: string,
  same: SamePeople = new Map(),
  portraits: ReadonlyMap<PersonId, MediaAsset> = new Map(),
): Promise<'done' | 'refused' | { reason: string }> => {
  const running = await engine()
  const member = running.membership.current().view.member(me())
  if (!member?.details) return 'refused'
  const { id } = view.suggestion
  if (collected().some((answer) => answer.suggestion.id === id && answer.reviewed)) return 'refused'
  // `view` is what was on screen; another phone's review may have arrived since.
  const latest = (await inInbox()).get(id) ?? view
  const decision = {
    reviewer: me(),
    reviewerRole: member.role,
    at: new Date().toISOString(),
    accept: accept || [],
    same,
  }
  const checked = reviewSuggestion(currentState(), latest, decision)
  if (Result.isFailure(checked)) return 'refused'
  if (accept) {
    const [failed] = checked.success.failed
    if (failed) {
      const [first] = failed.violations
      // The child may be someone the answer adds, so is only named in the state after it.
      const { state } = checked.success
      return {
        reason:
          first?.code === 'too-many-biological-parents'
            ? `${shortName(state, first.childId)} already has two parents.`
            : explain(state, failed.violations),
      }
    }
    if (checked.success.review.outcome === 'rejected' && portraits.size === 0) return 'refused'
    const written = change(message, (state) => {
      const applied = reviewSuggestion(state, latest, decision)
      if (Result.isFailure(applied)) return Result.fail([])
      return [...portraits].reduce(
        (result, [id, asset]) => Result.flatMap(result, (next) => setPortrait(next, id, asset)),
        Result.succeed(applied.success.state) as CommandResult,
      )
    })
    if (Result.isFailure(written)) return 'refused'
  }
  markReviewed(view.suggestion, checked.success.review)
  await postReview(view.suggestion, checked.success.review)
  return 'done'
}
