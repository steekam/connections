import { Api, Authentication, EnrolmentAuthentication } from '@tawi/api-contract'
import { Effect, Layer } from 'effect'
import { FetchHttpClient, HttpClientRequest } from 'effect/http'
import { HttpApiClient, HttpApiMiddleware } from 'effect/http-api'
import { expect, test } from 'vitest'
import { appFor, seedAccount } from './helpers'

// The app calls the Worker through the client derived from @tawi/api-contract.
const bearer = HttpApiMiddleware.layerClient(Authentication, ({ next, request }) =>
  next(HttpClientRequest.bearerToken(request, 'test-token')),
)

const enrolment = HttpApiMiddleware.layerClient(EnrolmentAuthentication, ({ next, request }) =>
  next(HttpClientRequest.bearerToken(request, 'enrolment-token')),
)

const run = async <A, E>(
  call: (client: HttpApiClient.ForApi<typeof Api>) => Effect.Effect<A, E>,
) => {
  const app = appFor(await seedAccount())
  const fetchApp: typeof fetch = (input, init) => app.fetch(new Request(input, init))
  return Effect.runPromise(
    HttpApiClient.make(Api, { baseUrl: 'https://app.test' }).pipe(
      Effect.flatMap(call),
      Effect.provide(Layer.mergeAll(bearer, enrolment, FetchHttpClient.layer)),
      Effect.provideService(FetchHttpClient.Fetch, fetchApp),
    ),
  )
}

test('the typed client decodes a success', async () => {
  expect(await run((client) => client.health())).toEqual({ ok: true })
})

test('the typed client receives typed errors', async () => {
  const error = await run((client) => Effect.flip(client.trees.list()))
  expect(error).toMatchObject({ _tag: 'NotImplemented', status: 501 })
})
