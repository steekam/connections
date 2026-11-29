/**
 * Keeps one replica in step with the server for as long as it runs: batches local changes,
 * seals them whether or not there is a connection, reconnects with backoff, and waits out a busy
 * server. The app starts one per open tree, in one tab only (Web Locks).
 */
import { Cause, Data, Duration, Effect, Fiber, Queue, Schedule, Stream } from 'effect'
import type { ServerMessage, Transport } from '../protocol'
import type { Replica } from './replica'
import { createSession } from './session'

export type SyncStatus = 'offline' | 'connecting' | 'syncing' | 'live'

export type ClientOptions = {
  replica: Replica
  transport: Transport
  /** How long local changes are gathered into one envelope. */
  flushWindow?: Duration.Input
  /** First and longest wait between attempts. */
  retry?: { base: Duration.Input; max: Duration.Input }
  onStatus?: (status: SyncStatus) => void
  /** The replica or the store failed. The client has stopped. */
  onError?: (error: unknown) => void
}

class Disconnected extends Data.TaggedError('Disconnected')<{ live: boolean }> {}

type Event = { type: 'message'; message: ServerMessage } | { type: 'closed' } | { type: 'push' }

export const createSyncClient = (options: ClientOptions) => {
  const { replica, transport } = options
  const window = options.flushWindow ?? Duration.seconds(2)
  const base = options.retry?.base ?? Duration.millis(500)
  const max = options.retry?.max ?? Duration.minutes(1)
  const status = options.onStatus ?? (() => {})

  const backoff = Schedule.min([Schedule.exponential(base), Schedule.spaced(max)]).pipe(
    Schedule.jittered,
  )

  let changes: Queue.Queue<void> | undefined
  /** The events of the connection that is open now. */
  let inbox: Queue.Queue<Event> | undefined

  /** A failure of the network behind the replica reconnects; a stopped replica ends the client. */
  const call = <T>(task: () => Promise<T>): Effect.Effect<T, Disconnected> =>
    Effect.tryPromise({ try: task, catch: (error) => error }).pipe(
      Effect.catch((error) =>
        replica.stopped ? Effect.die(error) : Effect.fail(new Disconnected({ live: false })),
      ),
    )

  const connection = Effect.scoped(
    Effect.gen(function* () {
      const events = yield* Queue.unbounded<Event>()
      status('connecting')
      const link = yield* Effect.acquireRelease(
        Effect.tryPromise({
          try: () =>
            transport.connect({
              message: (message) => void Queue.offerUnsafe(events, { type: 'message', message }),
              closed: () => void Queue.offerUnsafe(events, { type: 'closed' }),
            }),
          catch: () => new Disconnected({ live: false }),
        }),
        (open) =>
          Effect.sync(() => {
            inbox = undefined
            open.close()
          }),
      )
      const session = createSession(replica, (message) => link.send(message))
      inbox = events
      status('syncing')
      session.hello()
      let busy = 0
      for (;;) {
        const event = yield* Queue.take(events)
        if (event.type === 'closed') return yield* new Disconnected({ live: session.live })
        if (event.type === 'push') {
          yield* call(() => session.push())
          continue
        }
        const outcome = yield* call(() => session.receive(event.message))
        if (session.live) status('live')
        if (outcome === 'later') {
          const delay = Duration.min(
            Duration.times(Duration.fromInputUnsafe(base), 2 ** busy++),
            Duration.fromInputUnsafe(max),
          )
          yield* Effect.sleep(delay).pipe(
            Effect.andThen(Queue.offer(events, { type: 'push' })),
            Effect.forkScoped,
          )
        } else if (event.message.type === 'ack') busy = 0
      }
    }),
  )

  const connect = Effect.forever(
    connection.pipe(
      Effect.tapError(() => Effect.sync(() => status('offline'))),
      // Back off while attempts fail; a connection that got live starts again from the base.
      Effect.retry({ schedule: backoff, while: (error) => !error.live }),
      Effect.catch(() => Effect.sleep(base)),
    ),
  )

  const flush = Effect.tryPromise({ try: () => replica.flush(), catch: (error) => error }).pipe(
    Effect.andThen(
      Effect.sync(() => {
        if (inbox) Queue.offerUnsafe(inbox, { type: 'push' })
      }),
    ),
    Effect.catch((error) => Effect.sync(() => options.onError?.(error))),
  )

  const program = Effect.gen(function* () {
    const queue = yield* Queue.unbounded<void>()
    changes = queue
    // Local changes are sealed after a short window, online or not.
    yield* Stream.fromQueue(queue).pipe(
      Stream.groupedWithin(10_000, window),
      Stream.runForEach(() => flush),
      Effect.forkChild,
    )
    yield* flush
    yield* connect
  })

  let fiber: Fiber.Fiber<never, unknown> | undefined
  let unsubscribe: (() => void) | undefined

  return {
    start: (): void => {
      unsubscribe ??= replica.subscribe((event) => {
        if (event.type === 'local' && changes) Queue.offerUnsafe(changes, undefined)
      })
      fiber ??= Effect.runFork(
        program.pipe(
          Effect.tapCause((cause) =>
            Effect.sync(() => {
              if (!Cause.hasInterruptsOnly(cause)) options.onError?.(Cause.squash(cause))
            }),
          ),
        ) as Effect.Effect<never>,
      )
    },
    stop: async (): Promise<void> => {
      const running = fiber
      fiber = undefined
      changes = undefined
      unsubscribe?.()
      unsubscribe = undefined
      if (running) await Effect.runPromise(Fiber.interrupt(running))
      status('offline')
    },
  }
}

export type SyncClient = ReturnType<typeof createSyncClient>
