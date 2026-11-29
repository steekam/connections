import { Effect } from 'effect'
import { HttpServerRequest } from 'effect/http'
import { relyingParty } from '../auth/webauthn'

export const party = HttpServerRequest.HttpServerRequest.pipe(
  Effect.flatMap((request) => HttpServerRequest.toWeb(request).pipe(Effect.orDie)),
  Effect.map((request) => relyingParty(request.url)),
)
