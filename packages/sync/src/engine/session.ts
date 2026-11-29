/**
 * The protocol of one connection (data-schema §2.4), without timers: hello, catch up, then send
 * the outbox one envelope at a time. `client.ts` adds reconnecting and batching.
 */
import { envelopeHash } from '@tawi/crypto'
import type { ClientMessage, ServerMessage } from '../protocol'
import type { Replica } from './replica'

/** `later`: the server is busy (a rotation); call `push` again after a pause. */
export type SessionOutcome = 'ok' | 'later'

/** Resealing this often without an `ack` in between means something else is wrong. */
const MAX_RESEALS = 3

const sameBytes = (a: Uint8Array, b: Uint8Array): boolean =>
  a.length === b.length && a.every((byte, i) => byte === b[i])

export const createSession = (replica: Replica, send: (message: ClientMessage) => void) => {
  let live = false
  /** Receiving everything again, to fill a gap. Once per connection. */
  let refetching = false
  let refetched = false
  let inFlight: Uint8Array | undefined
  let blocked = false
  let reseals = 0

  let queue: Promise<unknown> = Promise.resolve()
  const run = <T>(task: () => Promise<T>): Promise<T> => {
    const result = queue.then(task)
    queue = result.catch(() => {})
    return result
  }

  const push = (): void => {
    if (!live || inFlight || blocked) return
    const entry = replica.nextOutgoing()
    if (!entry) return
    inFlight = envelopeHash(entry.envelope)
    send({ type: 'push', envelope: entry.envelope })
  }

  const handle = async (message: ServerMessage): Promise<SessionOutcome> => {
    switch (message.type) {
      case 'log':
        await replica.membershipChanged(message)
        blocked = false
        break
      case 'envelopes':
        await replica.receive(message.items, refetching)
        break
      case 'caught-up':
        if (replica.hasGaps() && !refetched) {
          // A gap is fetched again before anyone is told (crypto-design §6.2).
          refetched = refetching = true
          send({ type: 'hello', lastSeq: 0, logSeq: replica.logSeq })
          return 'ok'
        }
        refetching = false
        await replica.reportMissing()
        live = true
        await replica.flush()
        break
      case 'ack':
        await replica.acknowledged(message.hash)
        if (inFlight && sameBytes(inFlight, message.hash)) {
          inFlight = undefined
          reseals = 0
        }
        break
      case 'rejected': {
        // An answer about something this connection is no longer waiting for.
        if (!inFlight || !sameBytes(inFlight, message.hash)) return 'ok'
        inFlight = undefined
        const { reason, heads } = message
        if (reason === 'rotating' || reason === 'held') return 'later'
        // `role` too: one kind may be refused while the rest can still be sent.
        if (['epoch-stale', 'counter', 'chain', 'role'].includes(reason)) {
          if (++reseals > MAX_RESEALS) {
            reseals = 0
            return 'later'
          }
          blocked = !(await replica.reseal(heads))
          break
        }
        blocked = true
        await replica.rejected(reason)
        break
      }
    }
    push()
    return 'ok'
  }

  return {
    /** The first thing to send. */
    hello: (): void => send({ type: 'hello', lastSeq: replica.since, logSeq: replica.logSeq }),
    receive: (message: ServerMessage): Promise<SessionOutcome> => run(() => handle(message)),
    /** After new local changes were sealed, or after a pause. */
    push: (): Promise<void> => run(async () => push()),
    get live(): boolean {
      return live
    },
  }
}

export type Session = ReturnType<typeof createSession>
