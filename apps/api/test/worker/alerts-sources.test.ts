import { expect, test } from 'vitest'
import { cloudflareSources, writesTodaySql } from '../../src/alerts/sources'

test("today's data points are summed from our own dataset since 00:00 UTC", async () => {
  const bodies: string[] = []
  const fetcher = (async (url: string, init: RequestInit) => {
    if (url.endsWith('/analytics_engine/sql')) {
      bodies.push(String(init.body))
      return Response.json({ data: [{ n: 61_234 }] })
    }
    return new Response('{}', { status: 500 })
  }) as unknown as typeof fetch
  const sources = cloudflareSources(
    { token: 't', accountId: 'a', dataset: 'tawi_events' },
    () => Date.UTC(2026, 11, 11, 9),
    fetcher,
  )
  expect(await sources.usage()).toEqual({ aeWrites: 61_234 })
  expect(bodies[0]).toContain('SUM(_sample_interval)')
  expect(bodies[0]).toContain("toStartOfInterval(NOW(), INTERVAL '1' DAY)")
  expect(() => writesTodaySql('x; DROP')).toThrow()
})
