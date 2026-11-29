import { Api, NotImplemented } from '@tawi/api-contract'
import { Effect, Layer } from 'effect'
import { HttpApiBuilder } from 'effect/http-api'

// Groups whose endpoints later packages implement. Each one answers 501 after
// authentication, rate limiting and request validation have run, so the
// contract is enforced from day one.

const notImplemented = () => Effect.fail(new NotImplemented())

export const SystemHandlers = HttpApiBuilder.group(Api, 'system', (handlers) =>
  handlers.handle('health', () => Effect.succeed({ ok: true } as const)),
)

export const GroupsHandlers = HttpApiBuilder.group(Api, 'groups', (handlers) =>
  handlers.handleAll({ create: notImplemented, get: notImplemented }),
)

export const TelemetryHandlers = HttpApiBuilder.group(Api, 'telemetry', (handlers) =>
  handlers.handleAll({ report: notImplemented }),
)

export const WaitlistHandlers = HttpApiBuilder.group(Api, 'waitlist', (handlers) =>
  handlers.handleAll({ join: notImplemented }),
)

export const StubHandlers = Layer.mergeAll(
  SystemHandlers,
  GroupsHandlers,
  TelemetryHandlers,
  WaitlistHandlers,
)
