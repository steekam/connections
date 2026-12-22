# Telemetry

Telemetry exists to fix errors and trace slow paths, not to count usage. The rules are in brief 39: first-party only, no ids or content, and consent for anything a phone sends.

```
call sites → core (@tawi/telemetry: redacts and buckets) → sinks → TELEMETRY_SINKS picks which
```

Changing where data goes never touches a call site. A sink only receives records that already passed redaction.

| Part | Code |
|---|---|
| Core: trace ids, allow-list, buckets, fingerprints, breadcrumbs | `packages/telemetry` |
| Server service, tracer and redacting logger | `apps/api/src/telemetry.ts`, `log.ts`, `app.ts` |
| Phone: a small eager facade and a lazy runtime | `apps/app/src/support/telemetry*.ts` |
| Event allow-list and wire schema | `packages/api-contract/src/telemetry.ts` |
| Analytics Engine columns (extend them, never reorder) | `packages/telemetry/src/sinks/analytics-engine.ts` |
| Alerts | `apps/api/src/alerts`; runbook in `../delivery/playbooks.md` |

## Privacy classes

Decide the class before adding an event.

- **S, server aggregate.** A count of what the server already handles (route, status, bucket), with no tree hash. Needs no consent. The privacy notice mentions it.
- **C, consented phone event.** Something only the phone knows. Sent only while reports are on, never with an id.
- **X, do not collect:** family size or counts per tree; search text; relationship questions or results; couple-check use or verdicts; invites per tree; matching; tree hashes in Analytics Engine; device model, country or IP address; exact timings; session replay; per-user funnels; error messages; names, ids, content or free text.

Analytics Engine keeps each point with its time for 3 months. With few families, a rare event can point to one of them, so send buckets, never exact values.

**To reconsider:** the `screen` event for `/connections/couple` reveals couple-check use, which class X rules out.

## Behaviour worth knowing

- **One trace id per user action** (`traceparent`) travels from the phone to the API, the sync socket, the logs and any error report. It is random, never an account or tree id.
- **Phones send batches of up to 10 events** to `POST /api/telemetry/batch`: on the tenth event, after 15 s, when the page hides, or at once for an error. Families on one wifi share an address, and one request per event hit the limit.
- **Each item is checked against the shared schema before it leaves**, and dropped if it fails. `packages/telemetry` cannot import the contract, so the app injects the check.
- **A batch is retried once.** A 429 waits. Nothing is thrown into the app.
- **One address can send at most 300 events a minute** (`TELEMETRY_LIMIT`). The daily write budget relies on the `usage_aeWrites` alert.
- **Recent activity stays on the phone** (24 hours, 500 entries) whether or not reports are on. It leaves only when the person ticks the box on a feedback message, after a preview.
- **Alerts that come from phones see only people who turned reports on.**

## Resolve an error report

Source maps are published with the app, because the repo is public.

```
node scripts/resolve-frames.mjs --from https://app.tawi.steekam.me assets/index-Ab_1.js:3:456
```

## Add or switch a sink

1. Write `packages/telemetry/src/sinks/<name>.ts`, add its name to `src/names.ts` and its factory to `src/sinks/registry.ts`.
2. Add it to the contract test in `test/core.test.ts`.
3. Select it with `TELEMETRY_SINKS`: in `wrangler.jsonc` for the server, at build time for the phone.

- **OTLP:** add `otlp-http` and set `OTLP_ENDPOINT` (and `OTLP_HEADERS` as a secret). It sends the same redacted records.
- **Cloudflare traces stay off.** Their automatic attributes include URLs, which hold ids.

### Enable Sentry

Not enabled. `packages/telemetry/src/sinks/sentry.ts` throws unless built with `acknowledgeThirdParty: true`. Enabling it sends error reports to a third party, which the app promises not to do. So the privacy screen and docs must change, consent must be asked again, a data region must be chosen, and `connect-src` in both header files gains Sentry's host.

## Known limits

- Calls from handlers to the `TreeSync` object over RPC carry no trace. Only sockets do.
- Two actions that overlap on a phone can briefly share a trace.
