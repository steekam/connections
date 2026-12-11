# Telemetry

Telemetry exists to resolve errors and trace slow paths (`telemetry-audit.md` has the reasons and the privacy classes). It is built as layers, so changing where data goes (Cloudflare tracing, OpenTelemetry, Sentry) never touches a call site.

## Layers

```
call sites          phone: action(), timing(), crumb(), trackError()     server: Telemetry service, Effect.withSpan, logs
                                         │                                         │
core                @tawi/telemetry  span · event · timing · error · report · finishSpan
                    redaction and bucketing happen here, before any sink sees data
                                         │
sinks               console · noop · analytics-engine · beacon · otlp-http · (sentry, disabled)
                                         │
selection           server: TELEMETRY_SINKS in wrangler.jsonc     phone: build-time config + consent
```

- **Core** (`packages/telemetry`): plain TypeScript, no Effect or Solid. It owns trace context (W3C `traceparent`), the `Sink` interface, the attribute allow-list, id-shape guard, duration/size/count buckets, error fingerprints and the last ten breadcrumbs. Sinks only ever receive records that already passed redaction. A sink that throws or rejects is swallowed.
- **Server** (`apps/api/src/telemetry.ts`, `log.ts`, `app.ts`): `Config` reads `TELEMETRY_SINKS`. `TelemetryLive` provides the `Telemetry` service and a Tracer that bridges `Effect.withSpan` to the core. `RequestLog` runs each request inside the phone's trace, writes the log line with `traceId` and `release`, and records an `api` span (route, method, status, code). `TreeSync` records `treesync.hello`, `.flush`, `.fanout`, `.mirror` spans and a `sync_refused` event for every refused message.
- **Phone** (`apps/app/src/support/telemetry.ts`): a small eager facade that queues calls until the lazy `telemetry-runtime` chunk loads, so the first-load budget (340 kB gzipped) holds. `action('upload' | 'unlock' | 'sync' | 'sign-in' | 'sign-up', fn)` starts a trace for one user action. Every API request sends `traceparent`, and the sync socket sends it as `?traceparent=`.

### Batching on the phone

The `beacon` sink queues the events `toWire` accepts and sends them to `POST /api/telemetry/batch` (`{ events: [...] }`, 1 to 10 items). A batch goes out when:

- 10 events are queued, or
- 15 s after the first queued event (the timer is not reset by later ones), or
- the page is hidden or closing (`visibilitychange` to hidden, `pagehide`), or
- an `error` record arrives (sent at once, with whatever is queued).

Only one batch is in flight. Each item carries its own `traceparent`, because one batch can span several user actions. The request has `credentials: 'omit'` and `keepalive: true`, and ten items stay far below the 64 kB `keepalive` limit.

- **Compliance on send.** The app's lazy runtime gives the sink a `validate` check that decodes each item with the shared `TelemetryItem` schema (excess fields refused). An item that fails is dropped, never sent, and counted in the local activity buffer as a `telemetry_dropped` note with a reason and a count bucket, no values. `packages/telemetry` cannot import `@tawi/api-contract`, so the check is injected. The schema code is already in the first load (the API client uses it), so this cost 0.2 kB gzipped.
- **Failures.** A network failure or 5xx keeps the batch for one retry at the next flush, then drops it. A 429 waits for `Retry-After` (at most 2 minutes), else doubles the wait from 15 s up to 2 minutes; a success resets it. The queue holds at most 100 events and drops the oldest first. Any other 4xx drops the batch without a retry. Nothing is thrown into the app, and drop counts go only to the local buffer.
- **Consent.** Events are only queued while reports are on, and queued events are dropped if reports are turned off before the send.

## What is recorded

| Where | What |
|---|---|
| Phone timings (buckets only) | `start_to_interactive`, `signup`, `unlock` (apart from other work, because password stretching is deliberate), `first_upload`, `saved_everywhere`, `sync_round_trip`, `open_tree` |
| Phone errors | type, fingerprint, own frames (source-mapped later), last 10 breadcrumbs, release. Consent-gated |
| Phone sync failures | `network`, `conflict` |
| Server | `api` span per route and status; D1 and R2 spans; `TreeSync` flush and fan-out; every 5xx and refused message with route, status, code, trace id, release |

| Phone events (consent-gated) | `screen`, `signup_done`, `sync_failure` (`network`, `conflict`), `error_code`, `module_load_failed` (screen template and attempt count, after the retry gave up), `sw_update` (`offered`, `applied`, `failed`) and `vault_rollback_refused` (no attributes) |

Never recorded: account ids, tree ids, names, content, free text, exact durations. The trace id is random per session or action. The Worker applies its own limit to the endpoints (`TELEMETRY_LIMIT`, 30 requests a minute per address, one request counted per batch).

### Endpoints

| Endpoint | Body | Answer |
|---|---|---|
| `POST /api/telemetry/batch` | `{ events }`, 1 to 10 items of `TelemetryItem` (an event plus `traceparent`) | `204` when all items were accepted; `200 { accepted, rejected }` when some failed validation (each item is decoded alone, so one bad item does not drop the rest); `400` when the body is not an object or has 0 or more than 10 items; `429` when limited |
| `POST /api/telemetry` (legacy) | one event, trace in the `traceparent` header | `204`, `400`, `429` |

The legacy endpoint stays for phones that still run an older cached app. Remove it once the oldest app version still in use (the service worker updates every phone that opens the app) sends batches; check `appVersion` on `screen` events in Analytics Engine, and delete `report` in `packages/api-contract/src/telemetry.ts` and its handler.

### Ceiling per address

An address can send 30 requests a minute, and a request holds up to 10 events, so at most 300 events a minute, up to 432,000 a day. The Analytics Engine write budget (100,000 data points a day on the free plan) therefore relies on the usage alert `usage_aeWrites` in `alerts/config.ts`, which warns at 60,000 (see `playbooks.md`, "Alerts and usage watch").

### Analytics Engine columns (fixed, extended and never reordered)

Defined in `packages/telemetry/src/sinks/analytics-engine.ts`: `blob1` name, `blob2` release, `blob3` route or screen, `blob4` outcome or reason, `blob5` bucket label, `blob6` record kind, `blob7` trace id, `blob8` error code, `blob9` status, `blob10` fingerprint, `blob11` frames, `blob12` origin; `double1` duration bucket upper bound, `double2` status.

## Alerts and digest

`apps/api/src/alerts` runs from two Worker cron triggers (production only). It reads the dataset through the Analytics Engine SQL API and today's free-plan use through the GraphQL API, both with one read-only token, and emails the digest and threshold alerts through `SUPPORT_MAIL`. Thresholds live in `alerts/config.ts`, the pure evaluation in `alerts/evaluate.ts`, and the last send time per alert kind in D1 (`alert_state`). Phone-sourced alerts (first-upload failures, vault rollbacks) only see people who turned reports on. The runbook is in `docs/delivery/playbooks.md`.

## Release and source maps

The git SHA is injected at build (`RELEASE`; `mise run deploy:prod` passes `--var RELEASE:$(git rev-parse --short=8 HEAD)`) and stamped on every record. Vite emits source maps and they are published with the site (the repository is public, so a map reveals nothing more). The service worker does not precache them.

Resolve the frames of a report:

```
node scripts/resolve-frames.mjs assets/index-Ab_1.js:3:456
node scripts/resolve-frames.mjs --from https://tawi.example assets/index-Ab_1.js:3:456
```

## Local activity buffer

The phone keeps a bounded ring buffer of already-redacted records (events, span summaries, timings, errors) in IndexedDB, with a memory fallback. Defaults: 24 hours, 500 entries, about 256 kB, oldest evicted first (all options of `createRingBuffer`). It is written whether or not the person agreed to send reports, because it never leaves the phone by itself. Times are rounded to the minute, and entries hold no names, ids, dates or text.

- **Me → Recent activity** shows it in plain words, shows the exact stored JSON, and clears it.
- **Send feedback** has an unchecked "Include my recent activity (last 24 hours, N events)" with a "See what will be sent" preview. Only when ticked does `activity` go in the request. The server stores it with the message and adds it to the email.

## Choosing sinks

- Server: `TELEMETRY_SINKS` in `apps/api/wrangler.jsonc` (a comma list). Dev uses `console,analytics-engine`; preview and production use `analytics-engine`.
- Phone: `TELEMETRY_SINKS` at build time (default `console,beacon` in dev, `beacon` in production). `beacon` only sends when reports are on. `console` and `noop` need no consent because they send nothing.

### Add a sink

1. Write `packages/telemetry/src/sinks/<name>.ts` exporting a factory that returns `{ name, write(record), flush?() }`.
2. Add its name to `sinkNames` (`src/names.ts`) and its factory to the registry (`src/sinks/registry.ts`). The server and phone read the same names.
3. Add it to the sink contract test (`test/core.test.ts`), which checks every sink receives the same events.
4. Select it with `TELEMETRY_SINKS`.

### Switch to Cloudflare tracing or OTLP

- **OTLP**: set `TELEMETRY_SINKS=analytics-engine,otlp-http`, `OTLP_ENDPOINT` and, if needed, `OTLP_HEADERS` (a secret). The sink posts OTLP/JSON to `/v1/traces` and `/v1/logs`. It is off by default. The data is the same redacted records, so no field reaches a third party that the first-party endpoint did not already hold.
- **Cloudflare tracing**: `observability.traces` in `wrangler.jsonc`. It stays off, because automatic span attributes include URLs, which hold ids. Turn it on only if those attributes can be redacted. Our own spans (the `api` and `treesync.*` records) give the same route and timing view without that risk.

### Enable Sentry (not enabled, and not offered anywhere)

`packages/telemetry/src/sinks/sentry.ts` maps records to Sentry events but throws unless built with `acknowledgeThirdParty: true`. Enabling it would cost:

- **Privacy**: error reports (type, frames, breadcrumbs, release, trace id) go to a third party. The privacy screen and the docs promise first-party only, so both must change, consent must be asked again, and the DPA and data region must be chosen.
- **CSP** (`apps/api/src/http/security-headers.ts` and `apps/app/public/_headers`, kept identical by a test): `connect-src` gains the Sentry ingest host. The SDK is not needed, since the sink posts events itself, so `script-src` stays `'self'`.
- **Budget**: no extra bundle, because the sink is lazy.

## Which Effect pieces are used

| Piece | Used? | Why |
|---|---|---|
| `Tracer`, `Effect.withSpan`, `Tracer.ParentSpan` | yes | `bridgeTracer` turns Effect spans into core span records; `ParentSpan` carries the phone's trace into handlers and the logger |
| `Effect.annotateCurrentSpan`, log annotations | yes | `CurrentLogAnnotations` carries `release`; the logger adds `traceId` from the parent span |
| Custom `Logger` | yes | the redacting logger writes `traceId`, `release`, `reason`, `fingerprint` and still drops anything not allow-listed (behaviour tests unchanged) |
| `Config` / `Redacted` | yes | `TELEMETRY_SINKS` through `Config`; `OTLP_HEADERS` as `Redacted` |
| `Cause` | yes | `errorCodeOf` and the 5xx path classify defects and failures |
| `Metric` | no | Workers keep no process between requests, so in-memory counters would reset; Analytics Engine data points are the metrics |
| Effect OTLP exporters | no | they pull a larger bundle and send unredacted span attributes; our `otlp-http` sink sends the redacted records |
| Effect on the phone | no | the phone core stays plain TypeScript so the first load fits the budget |

## Known limits

- Calls from handlers to the `TreeSync` object over RPC carry no trace. Only sockets do.
- The phone's "active trace" is module-level, so two overlapping actions can briefly share one.
