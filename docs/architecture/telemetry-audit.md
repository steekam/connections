# Telemetry audit (2026-12-05)

## Status (2026-12-06)

Built as swappable layers; see `telemetry.md` for the design, sinks and how to switch them.

| Build list item | Status |
|---|---|
| 1. Trace id and release on every request, log line and report | Done: `traceparent` per action, on every API request and the sync socket |
| 2. Server `api` points with status, code, duration bucket, trace id | Done: `api` span through the `analytics-engine` sink |
| 3. Source-mapped, fingerprinted client errors with breadcrumbs | Done: maps published; `scripts/resolve-frames.mjs` resolves frames |
| 4. `TreeSync` spans and refusals | Done: `treesync.*` spans and `sync_refused` events |
| 5. Phone timing marks | Done: start, sign-up, unlock, first upload, saved everywhere, sync round trip, open tree |
| 6. Daily digest and 5xx email | Done: scheduled Worker, `apps/api/src/alerts`; runbook in `docs/delivery/playbooks.md` |
| 7. Free-plan budget watch | Done: Durable Object rows, D1 rows and Workers requests read through the GraphQL API; R2 not watched (monthly limits) |
| 8. Small consented events (`module_load_failed`, `sw_update`, queue depth) | `module_load_failed`, `sw_update` and `vault_rollback_refused` done; queue depth not built |
| Telemetry rate limit | Done: `TELEMETRY_LIMIT` |
| `network` and `conflict` sync failures | Done: sent from `sharing/live.ts` |

Added beyond the list: a local activity buffer on the phone (Me → Recent activity), shared with a feedback message only when the person ticks a box. The sections below are the audit as written, kept for the reasoning.

## Purpose (owner, 2026-12-05): fix errors faster and trace performance

Telemetry exists to resolve errors and trace slow paths, not to count usage. That reorders the work below: rows about volume or adoption (feedback volume, sign-in by method as a share, matching) drop out, and the pieces that make one failure traceable from the phone to the server move to the top.

**What error resolution needs**
1. **One trace id per action.** The phone makes a random id for each user action (an upload, an unlock, a sync) and sends it as a header. The API, the `TreeSync` object and every log line carry it, and an error report quotes it. The id is random per session, never an account or tree id.
2. **Error reports a developer can use.** Release id (git SHA), screen, a readable stack with source maps (the repo is public, so publishing maps costs nothing), a fingerprint that groups the same error, and the last ten breadcrumbs (screen names and action names only, never values).
3. **Server errors with the same shape.** Every 5xx and every refused message logs route, status, error code, trace id and release, kept beyond the 3-day free log window by writing a data point to Analytics Engine.

**What performance tracing needs** (all bucketed, no exact values)
- Phone timings: start to interactive, unlock (password stretching is deliberate, so track it apart), first upload, change to "Saved everywhere", sync round trip, time to open the tree.
- Server spans: API duration by route, `TreeSync` flush and fan-out time, D1 query time, R2 time.
- Cloudflare's built-in traces are off for URL privacy; turn them on only if their span attributes can be redacted, otherwise use our own timing fields.

**Re-ranked build list**
1. Trace id plus release id on every request, log line and report (Small).
2. Server `api` points: status, error code, duration bucket, trace id (Medium).
3. Source-mapped, fingerprinted client error reports with breadcrumbs (Medium).
4. `TreeSync` spans and refusals (Medium).
5. Phone timing marks: unlock, first upload, sync round trip, start (Small).
6. Daily digest plus immediate email on 5xx, refused rollback or first-upload failure (Small to Medium).
7. Free-plan budget watch, because hitting a limit shows up as errors (Medium).
8. Small consented events (`module_load_failed`, `sw_update`, queue depth) (Small each).

Every family now syncs to the server, but the owner sees almost nothing of that path. Rules from brief 39 hold: first-party only, no ids or content, consent for anything the phone sends.

## What is measured today

- **Phone, with consent** (`packages/api-contract/src/telemetry.ts`): screen, sign-up finished (passkey or password), sync failure (`network` and `conflict` are defined but never sent), error type and code locations, API error tag, boot and sign-up timings.
- **Server**: one redacted Workers Logs line per API request (route, status, duration), plus rate-limit hits, `blob.stored` and failed feedback emails (`apps/api/src/log.ts`). Workers Logs on the free plan keeps 3 days, so none of this builds a trend.
- **Feedback**: stored in D1 and emailed. **Uptime**: a daily check of three URLs (`uptime.yml`); the brief's "on each deploy" is not built.
- **Promised in `deployment.md`, not built**: server metrics in Analytics Engine, Durable Object logs, Cloudflare alerts.

Biggest blind spot: `TreeSync` (`apps/api/src/tree-sync.ts`) logs nothing, and only opted-in phones write to Analytics Engine.

## Privacy classes

- **S, server aggregate.** A count of what the server already handles (route, status, bucket), with no tree hash. It reveals nothing new, so it needs no consent; the privacy notice should mention it.
- **C, consented phone event.** Something only the phone knows. Sent only with reports on, and never with an id.
- **X, do not collect.**

Analytics Engine keeps every point, with its timestamp, for 3 months. With five pilot families a rare event can point to one family, so send buckets, never exact values.

## Gaps

| Gap | Why it matters | Event or metric | Class | Effort |
|---|---|---|---|---|
| API outcomes not kept | Failures vanish after 3 days | Server `api` point: route, status, duration bucket | S | Medium |
| Sync is invisible | Sync is now the core path | DO `sync` points: socket opened, hello or envelope refused by reason, flush ms bucket | S | Medium |
| First-upload success and duration | A failed first upload silently leaves a family on one phone | `first_upload`: ok/fail, duration bucket, piece-count bucket | C | Small |
| Vault conflicts and refused rollbacks | Conflicts mean two phones race; a refused rollback can mean an attack | 409s on `/api/vault` from `api`; `vault_rollback_refused` from the phone | S + C | Small |
| Sign-in and recovery by method | Do passkeys and the recovery page work? | Outcome per route via `api`; phone adds `signin_done` (lock, failed step) | S + C | Small |
| Safari script-load failures | `retryImport` ends on "Try again" with no record | `module_load_failed`: screen, attempt count | C | Small |
| Service-worker update failures | Elders stuck on an old version | `sw_update`: offered, applied, failed | C | Small |
| Offline queue depth | Edits stuck on weak networks | `queue` bucket on reconnect (0, 1–10, 11–100, 100+) | C | Small |
| `network` and `conflict` sync failures never sent | Undercounts the commonest failure | Emit them in `sharing/live.ts` | C | Small |
| Free-plan budget | Past a limit, writes fail until 00:00 UTC | Daily GraphQL read of DO and D1 rows written, requests, AE points | S | Medium |
| Rate-limit hits | Elders retyping passwords get locked out | 429s in `api` | S | In row 1 |
| Feedback volume | No trend | Daily D1 count | S | Small |
| Telemetry shares the 300/min limit | One address could exhaust the 100k daily AE writes | Own limit, e.g. 30/min | — | Small |
| Cross-family matching | Not built | None | X | — |

## Schema

One dataset, fixed columns: `blob1` event, `blob2` version, `blob3` route or screen, `blob4` outcome, `blob5` bucket; `double1` ms bucket. About 8,000 server points a day fit the free 100,000.

## Dashboard and alerts (all free)

A daily cron Worker (or a GitHub Action with an Analytics Engine read token) queries the dataset and emails a digest through `SUPPORT_MAIL`:

```sql
SELECT blob1 event, blob3 route, blob4 outcome, SUM(_sample_interval) n
FROM tawi_events WHERE timestamp > NOW() - INTERVAL '1' DAY
GROUP BY event, route, outcome ORDER BY n DESC
```

The digest adds p95 flush time (`quantileWeighted(0.95, double1, _sample_interval)`), feedback count and budget use. It emails at once on: 5xx above 2%, any refused rollback, first-upload failures above 10%, or DO rows written above 60,000 (the move point in `deployment.md`). `uptime.yml` should also run after each deploy and check that `/sync` accepts a socket upgrade.

## Ranked build list

1. Server `api` points per request (Medium): uploads, vault conflicts, sign-in, recovery and 429s for everyone, no consent needed.
2. Daily digest and threshold email (Small–Medium).
3. `TreeSync` points: opens, refusals, flush time (Medium).
4. Budget watch against the free limits (Medium).
5. Phone events: `first_upload`, `vault_rollback_refused`, `module_load_failed`, `sw_update`, plus the missing sync kinds (Small each).
6. Uptime on deploy, plus the socket check (Small).
7. Telemetry rate limit; queue-depth bucket (Small).

## Do not instrument

Family size or counts per tree; search text; relationship inputs or results; couple-check use or verdicts (reconsider the existing `/connections/couple` screen event); invites per tree; matching; tree hashes in Analytics Engine; device model, country or IP; exact timings; session replay; per-user funnels; error messages.
