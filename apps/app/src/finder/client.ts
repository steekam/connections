/** Asks the finder worker, giving it the newest tree first. */
import type { PersonId, TreeState } from '@tawi/domain'
import { createEffect, createSignal } from 'solid-js'
import { finderWorkerUrl } from '../pwa/trusted-types'
import type { Family } from '../state/family'
import type { Answers, Question, Reply, Request } from './protocol'

let worker: Worker | undefined
let sent: TreeState | undefined
let last = 0
const waiting = new Map<number, (answer: never) => void>()

const start = (): Worker => {
  const started = new Worker(finderWorkerUrl(), { type: 'module' })
  started.addEventListener('message', ({ data }: MessageEvent<Reply>) => {
    waiting.get(data.id)?.(data.answer as never)
    waiting.delete(data.id)
  })
  return started
}

export const ask = <Q extends Question>(family: Family, question: Q): Promise<Answers[Q['kind']]> =>
  new Promise((resolve) => {
    worker ??= start()
    if (sent !== family.state) {
      sent = family.state
      const tree: Request = { type: 'tree', treeId: family.device.treeId!, state: sent }
      worker.postMessage(tree)
    }
    last += 1
    waiting.set(last, resolve)
    const request: Request = { type: 'question', id: last, question }
    worker.postMessage(request)
  })

export type Answered<Q extends Question> = { question: Q; answer: Answers[Q['kind']] }

/**
 * The newest answer to `question`, asked again whenever it or the family changes. Until the
 * next answer arrives this still holds the previous one, so check `question` where it matters.
 */
export const useAnswer = <Q extends Question>(
  family: () => Family,
  question: () => Q | undefined,
): (() => Answered<Q> | undefined) => {
  const [answered, setAnswered] = createSignal<Answered<Q> | undefined>()
  createEffect(
    () => {
      const asked = question()
      return asked && { family: family(), asked }
    },
    (next) => {
      if (!next) return
      let wanted = true
      void ask(next.family, next.asked).then((answer) => {
        if (wanted) setAnswered(() => ({ question: next.asked, answer }))
      })
      return () => {
        wanted = false
      }
    },
  )
  return answered
}

type Tie = { state: TreeState; meId: PersonId; label: string }

const ties = new Map<PersonId, Tie>()
const asking = new Map<PersonId, TreeState>()
const wantedTies = new Set<PersonId>()
const [arrived, setArrived] = createSignal(0)

const askTies = (family: Family, meId: PersonId) => {
  const ids = [...wantedTies]
  wantedTies.clear()
  void ask(family, { kind: 'ties', meId, ids }).then((labels) => {
    for (const id of ids) {
      ties.set(id, { state: family.state, meId, label: labels[id] ?? '' })
      asking.delete(id)
    }
    setArrived((n) => n + 1)
  })
}

/**
 * What `id` is to the person holding the phone: "you", "your grandmother". Empty until the
 * worker has answered, and when the phone does not know who that is.
 */
export const tieToMe = (family: Family, id: PersonId): string => {
  arrived()
  const { meId } = family.device
  if (!meId) return ''
  const known = ties.get(id)
  const fresh = known?.state === family.state && known.meId === meId
  if (!fresh && asking.get(id) !== family.state) {
    asking.set(id, family.state)
    if (wantedTies.size === 0) queueMicrotask(() => askTies(family, meId))
    wantedTies.add(id)
  }
  return known?.meId === meId ? known.label : ''
}
