/** The typed client for the Worker. The session travels in an HttpOnly cookie. */
import { Api, requestHeader } from '@tawi/api-contract'
import { Effect } from 'effect'
import { FetchHttpClient, HttpClient, HttpClientRequest } from 'effect/http'
import { HttpApiClient } from 'effect/http-api'
import { reportApiFailure } from '../support/telemetry'

type Client = HttpApiClient.ForApi<typeof Api>

const client = HttpApiClient.make(Api, {
  baseUrl: window.location.origin,
  transformClient: HttpClient.mapRequest(HttpClientRequest.setHeader(requestHeader, '1')),
}).pipe(Effect.provide(FetchHttpClient.layer))

/**
 * Runs one call. A refusal rejects with the contract's error, whose `_tag` names the problem,
 * so the tag is read from the typed failure channel rather than sniffed off the rejection.
 */
export const api = <A, E extends { readonly _tag: string }>(
  call: (client: Client) => Effect.Effect<A, E>,
): Promise<A> =>
  Effect.runPromise(
    Effect.flatMap(client, call).pipe(
      Effect.tapError((error) => Effect.sync(() => reportApiFailure(error._tag))),
    ),
  )

export const refusal = (error: unknown): string | undefined =>
  typeof error === 'object' && error !== null && '_tag' in error ? String(error._tag) : undefined
