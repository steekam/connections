/** The typed client for the Worker. The session travels in an HttpOnly cookie. */
import { Api, requestHeader } from '@tawi/api-contract'
import { Effect } from 'effect'
import { FetchHttpClient, HttpClient, HttpClientRequest } from 'effect/http'
import { HttpApiClient } from 'effect/http-api'
import { reportApiFailure, traceparent } from '../support/telemetry'

type Client = HttpApiClient.ForApi<typeof Api>

const client = HttpApiClient.make(Api, {
  baseUrl: window.location.origin,
  // Every request names its trace: the current action's, or this page load's. The header is the
  // W3C `traceparent`, so the Worker, its logs and any OpenTelemetry collector can join it.
  transformClient: HttpClient.mapRequest((request) =>
    request.pipe(
      HttpClientRequest.setHeader(requestHeader, '1'),
      HttpClientRequest.setHeader('traceparent', traceparent()),
    ),
  ),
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
      // The client would add a `traceparent` of its own span; ours is the one that follows the action.
      Effect.provideService(HttpClient.TracerPropagationEnabled, false),
    ),
  )

export const refusal = (error: unknown): string | undefined =>
  typeof error === 'object' && error !== null && '_tag' in error ? String(error._tag) : undefined
