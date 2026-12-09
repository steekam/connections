/**
 * What relatives sent back through "Ask for their side" links. A keeper's phone opens each answer
 * and posts it to the family's details inbox as a suggestion; an owner or editor accepts it there.
 */
import { formSuggestionId, init, openFormAnswer } from '@tawi/crypto'
import {
  asId,
  encodeId,
  foldInbox,
  reviewSuggestion,
  suggestionFromAnswer,
  type AccountId,
  type Suggestion,
  type SuggestionId,
  type SuggestionView,
} from '@tawi/domain'
import { Result } from 'effect'
import { ensureSession, signer } from '../account/account'
import { api } from '../account/api'
import { decodeInbox } from '../cross/actions'
import { encodeRecord } from '../data/sync-codec'
import { createSyncStore } from '../data/sync-store'
import { change, currentDevice, currentState, db, familyVault } from '../state/family'
import { engine } from './live'

export type Answers = {
  /** In the family's inbox, for this phone to accept or not. */
  waiting: SuggestionView[]
  /** Who sent the answers this account cannot post, because it may not see family details. */
  locked: string[]
}

const me = (): AccountId => signer().accountId as AccountId

/** Posted or answered here, and not yet back from the server. */
const posted = new Set<SuggestionId>()
const answered = new Set<SuggestionId>()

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

/** The answers in the server's drop box that are not in the inbox yet, opened. */
const fromDropBox = async (known: ReadonlyMap<SuggestionId, unknown>): Promise<Suggestion[]> => {
  const device = currentDevice()!
  const links = new Map(
    (device.formLinks ?? [])
      .filter((link) => link.treeId === device.treeId)
      .map((link) => [link.id, link]),
  )
  if (links.size === 0) return []
  const { membership } = await engine()
  await init()
  await ensureSession()
  const answers = await api((c) => c.forms.collect())
  return answers.flatMap(({ id: answerId, linkId, sealed }) => {
    const link = links.get(linkId)
    if (!link) return []
    // Anyone holding the link can send bytes that do not open, or an answer that is not one.
    // Such an answer is left out, and hides nothing else.
    try {
      const id = asId('suggestion', encodeId(formSuggestionId(link.secret, answerId)))
      if (known.has(id)) return []
      const made = suggestionFromAnswer(openFormAnswer(link.secret, sealed), {
        id,
        proposedBy: me(),
        proposerRole: membership.current().view.member(me())?.role,
        createdAt: new Date().toISOString(),
        anchorId: link.anchorId,
      })
      if (Result.isSuccess(made)) return [made.success]
      console.warn(made.failure)
    } catch (error) {
      console.warn(error)
    }
    return []
  })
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

/** Moves new answers into the inbox, and says what is waiting there. */
export const collectAnswers = async (): Promise<Answers> => {
  const running = await engine()
  const member = () => running.membership.current().view.member(me())
  let views = await inInbox()
  let locked: string[] = []
  try {
    const fresh = await fromDropBox(views)
    if (!member()?.details) {
      locked = fresh.map((suggestion) => suggestion.evidence!.name!)
    } else if (fresh.length > 0) {
      for (const suggestion of fresh) {
        if (posted.has(suggestion.id)) continue
        await running.replica.sendInbox(encodeRecord(suggestion), true)
        posted.add(suggestion.id)
      }
      views = await arrival(fresh.map((suggestion) => suggestion.id))
    }
  } catch (error) {
    // Offline, or signed out: what is already in the inbox can still be looked at.
    console.warn(error)
  }
  const waiting = [...views.values()].filter(
    (view) => view.status === 'pending' && !answered.has(view.suggestion.id),
  )
  return { waiting, locked }
}

/**
 * Adds the accepted changes to the family as one change, with one Undo; `false` turns the whole
 * suggestion down. The review is posted either way.
 */
export const answerSuggestion = async (
  view: SuggestionView,
  accept: readonly number[] | false,
  message: string,
): Promise<'done' | 'refused'> => {
  const running = await engine()
  const member = running.membership.current().view.member(me())
  if (!member?.details) return 'refused'
  const decision = {
    reviewer: me(),
    reviewerRole: member.role,
    at: new Date().toISOString(),
    accept: accept || [],
  }
  const checked = reviewSuggestion(currentState(), view, decision)
  if (Result.isFailure(checked)) return 'refused'
  if (accept) {
    if (checked.success.review.outcome === 'rejected') return 'refused'
    const written = change(message, (state) => {
      const applied = reviewSuggestion(state, view, decision)
      return Result.isSuccess(applied) ? Result.succeed(applied.success.state) : Result.fail([])
    })
    if (Result.isFailure(written)) return 'refused'
  }
  await running.replica.sendInbox(encodeRecord(checked.success.review), true)
  answered.add(view.suggestion.id)
  return 'done'
}
