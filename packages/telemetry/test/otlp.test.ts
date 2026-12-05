import { expect, test } from 'vitest'
import { createTelemetry } from '../src/core'
import { buildLogsPayload, buildTracesPayload } from '../src/sinks/otlp-http'
import type { Sink, TelemetryRecord } from '../src/types'

const records: TelemetryRecord[] = []
const sink: Sink = { name: 'capture', write: (r) => void records.push(r) }
const t = createTelemetry({ release: 'abc12345', sinks: [sink], now: () => 1_700_000_000_000 })
const trace = t.startTrace()
const bound = t.forTrace(trace)
bound.span('api', { route: '/api/trees', status: 500, outcome: 'error' }, () => {})
bound.event('sync_failure', { kind: 'network' })
const options = { serviceName: 'tawi-api', endpoint: 'https://c.example' }

test('spans become OTLP/JSON spans with hex ids and a status', () => {
  const payload = buildTracesPayload(records, options, 'abc12345')
  const resource = payload.resourceSpans[0]!
  expect(resource.resource.attributes).toContainEqual({
    key: 'service.name',
    value: { stringValue: 'tawi-api' },
  })
  expect(resource.resource.attributes).toContainEqual({
    key: 'service.version',
    value: { stringValue: 'abc12345' },
  })
  const [span] = resource.scopeSpans[0]!.spans
  expect(span).toMatchObject({
    traceId: trace.traceId,
    name: 'api',
    startTimeUnixNano: '1700000000000000000',
    status: { code: 1 },
  })
  expect(span!.attributes).toContainEqual({ key: 'status', value: { intValue: '500' } })
})

test('events become log records tied to the trace', () => {
  const payload = buildLogsPayload(records, options, 'abc12345')
  const logs = payload.resourceLogs[0]!.scopeLogs[0]!.logRecords
  expect(logs).toHaveLength(1)
  expect(logs[0]).toMatchObject({ body: { stringValue: 'sync_failure' }, traceId: trace.traceId })
})
