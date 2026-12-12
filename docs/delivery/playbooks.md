# Delivery playbooks

Commands from the [workflow audit](workflow-audit.md). All run with `mise run <task> -- <flags>`.

| Command | What it does |
|---|---|
| `verify` | Format, lint, typecheck, unit tests, then e2e on free ports. Rebuilds only when sources changed. Prints `VERIFY PASS chromium 68/68 webkit 61/61 3m12s <sha>` or `VERIFY FAIL …` with the first failing tests and the log path. Flags: `--fast` (no `@multi`), `--affected` (packages changed since the merge base with main), `--project chromium,webkit`. |
| `integrate` | Merges every unmerged `feat/*`, `fix/*`, `design/*`, `lab/*` branch into a scratch worktree, runs `verify` there, prints the verdict and conflicting files, removes the worktree. `--only a,b` limits the branches. Other flags go to `verify`. |
| `release` | On clean, pushed `main`: waits for CI on this SHA (`gh run watch`), runs `deploy:app`, `deploy:site`, then `smoke`. `--dry-run` stops before the CI wait. |
| `deploy:app`, `deploy:site` | Rebuild only if sources changed; skip the deploy if the same sources were already deployed from this machine (`--force` overrides). `deploy:prod` still deploys both unconditionally. |
| `smoke` | Checks the live app: health, landing and Help pages, `index-*` assets match `dist-manifest.json`, security headers, and one sign-up that must reach "Saved everywhere". **It leaves a test account** whose login and first name start with `smoke-`; delete those when cleaning up. `SMOKE_URL`, `SMOKE_SITE_URL`, `SMOKE_SIGNUP=0`, `SMOKE_SKIP_MANIFEST=1` adjust it. |
| `check` | Typecheck and test packages changed since the branch point (since `origin/main` when on main). |
| `hooks:install` | Sets `core.hooksPath` to `.githooks`. The pre-push hook runs `verify --fast --affected`. Skip once with `git push --no-verify`. |

`verify` records its processes in `.wrangler/verify-<port>.pid` and stops only those and whatever listens on its own four ports. Logs are in `.wrangler/verify/`.

## Alerts and usage watch

A scheduled Worker (`apps/api/src/alerts`) reads Analytics Engine and Cloudflare's analytics, then emails `SUPPORT_EMAIL` through `SUPPORT_MAIL`. Every threshold is in `apps/api/src/alerts/config.ts`; the logic is pure and tested in `apps/api/test/node/alerts.test.ts`. Emails hold counts only, never an id, name or message.

- Checked every 30 minutes; there is no daily email. One email per alert kind per cooldown (1 hour; 6 hours for first uploads and usage), and kinds that fire together share one email. A failed send is not recorded, so the next check tries again. State is the D1 table `alert_state`.

| Alert | Fires when | What it means | What to do |
|---|---|---|---|
| `server_errors` | 5xx above 2% of API requests in the last hour (at least 25 requests) | The API or a Durable Object is failing | Open Workers Logs for the Worker and filter `status` 500+; the fingerprint and trace id are on each line. If it began at a deploy, `wrangler rollback --env production`. If it is D1 or Durable Object limit errors, see the usage alerts |
| `vault_rollback_refused` | Any phone refused an older vault in the last hour (needs reports on) | The server showed an older vault than the phone had seen: a D1 restore (Time Travel), a bad rollback, or a hostile server | Check whether D1 Time Travel or a migration ran. If not, treat it as an incident: stop deploys, keep the D1 bookmark, ask affected people not to sign in again until it is understood |
| `first_upload_failures` | Above 10% of first uploads failed in the last 24 hours (at least 5, reports on) | New families may be stuck on one phone, with no copy on the server | Look at `sync_failure` kinds and 5xx on `/api/trees` with the query in "Reading the events"; run `mise run smoke`; fix, then ask affected testers to open the app again (the upload retries) |
| `usage_doRowsWritten` | Durable Object rows written today reach 60,000 of 100,000 | `TreeSync` is writing more than planned; at the limit sync writes fail until 00:00 UTC | Find the cause (a loop, a client retrying, a growth spike). If growth is real, this is the move point in `deployment.md` (Workers Paid, $5 a month) |
| `usage_d1RowsWritten`, `usage_d1RowsRead`, `usage_workerRequests` | 60% of the daily free limit (D1 reads 3 million of 5 million) | The same, for D1 or requests | As above. For reads, look for a query without an index |
| `usage_aeWrites` | Analytics Engine data points written today reach 60,000 of 100,000 | Phones or the Worker write more events than planned. Past the limit, writes are dropped until 00:00 UTC, so alerts go blind | Count events by name with the query in "Reading the events" and look for a loop. One address can send at most 300 events a minute (30 batch requests × 10). Lower `TELEMETRY_LIMIT` or the batch size if one client is the cause |

GraphQL has no account-level dataset for Analytics Engine writes, so the Worker sums `_sample_interval` in our own dataset since 00:00 UTC through the SQL API. It is an estimate when Analytics Engine has sampled, and it counts what the dataset kept.

Not watched: R2 limits are monthly (10 GB, 1 million writes, 10 million reads) and near zero until photos exist; check the R2 page in the dashboard now and then.

### Reading the events

This query counts the last day's events. `detail` holds the `sync_failure` kind, and `status` the HTTP status of `api` rows. Run it with the token and account id from the setup below:

```
curl "https://api.cloudflare.com/client/v4/accounts/$CF_ACCOUNT_ID/analytics_engine/sql" \
  -H "Authorization: Bearer $CF_API_TOKEN" \
  --data "SELECT blob1 AS name, blob3 AS route, blob4 AS detail, double2 AS status, SUM(_sample_interval) AS n FROM tawi_events WHERE timestamp > NOW() - INTERVAL '1' DAY GROUP BY name, route, detail, status ORDER BY n DESC"
```

If no email ever arrives, check the Worker's logs for `alerts` lines: `not-configured` means a secret is missing, `unreadable` means a Cloudflare read failed (token scope), `email-not-sent` means Email Routing refused the send.

### One-time setup (dashboard and secrets)

1. Create an API token (My Profile → API Tokens → Custom): permission **Account → Account Analytics → Read**, limited to this account. It reads both the Analytics Engine SQL API and the GraphQL API.
2. `pnpm --filter @tawi/api exec wrangler secret put CF_API_TOKEN --env production`
3. `pnpm --filter @tawi/api exec wrangler secret put CF_ACCOUNT_ID --env production` (the 32-character account id).
4. Apply migration `0009_alert_state.sql` to production D1 (`pnpm --filter @tawi/api exec wrangler d1 migrations apply tawi-prod --env production --remote`), then `mise run release`. The cron trigger is in `wrangler.jsonc`.
5. Check with `wrangler tail --env production` at the next :00 or :30; a quiet system sends no email, so lower a threshold briefly in `config.ts` to see one.

## Worker brief template

```
Branch: <feat|fix|design|lab>/<name>, rebased on main.
You own: <files or folders>. Do not edit anything else.

Verify with exactly: mise run verify
Done = two consecutive runs both ending in `VERIFY PASS …` for the same commit.
Paste both lines in your final message. If a run fails, paste the `VERIFY FAIL` line and the first failing test.

Forbidden: pkill or killall of any kind (verify cleans up its own servers), git push,
deploys, leaving stray specs or servers behind, retries added to the config.
```

## Merge and verify

1. `mise run integrate` (or `-- --only a,b`) to find conflicts and semantic breaks between branches before merging.
2. Merge the branches into `main`, one at a time. Fix conflicts named in the integrate output.
3. `mise run verify`. Run it in full (no `--fast`) when sync, the tree or `e2e/` changed. A worker's pasted `VERIFY PASS` for the same SHA can be trusted without a rerun.
4. Push, then `mise run release`.

## Deploy and smoke

1. Push `main`. The pre-push hook runs the affected gate.
2. `mise run release`. It refuses a dirty tree, an unpushed HEAD or a red CI.
   A docs-only HEAD gets no CI run, so it stops with "no CI run". Start one with `gh workflow run CI --ref main`, then release again.
3. Before migrations, bookmark D1 Time Travel: `pnpm --filter @tawi/api exec wrangler d1 time-travel info tawi-prod --env production`.
4. If smoke fails after the deploy, roll back with `pnpm --filter @tawi/api exec wrangler rollback --env production`, then investigate.
5. Delete accumulated `smoke-` accounts occasionally.

## Flake triage

1. Reproduce one spec: `pnpm --filter e2e exec playwright test -c flashwright.config.ts --project=webkit --repeat-each=10 --workers=1 tests/<file>.spec.ts`. Do not rerun the whole suite.
2. If the failure comes from your change, fix it.
3. **Quarantine rule:** a test that fails twice for reasons unrelated to the change under test gets `@quarantine` added to its title. `flashwright.config.ts` skips `@quarantine` on both browsers, so nothing runs the test until it is fixed.
4. Add a row below in the same commit: test, owner, date quarantined. A quarantine lasts 7 days; fix the test or delete it.
5. Do not add retries to the config.
6. Navigate, reload and go offline through the helpers in `fixtures.ts`, and wait for the URL to change after a Save.

### Quarantined tests

| Test | Owner | Quarantined on |
|---|---|---|
| none | | |

## Test tiers

- Unit tests prove rules.
- E2e tests, `@multi` (several phones) included, run on chromium and webkit. `verify --fast` skips `@multi` locally.
- Nothing runs on a schedule. Tests run before a release (`verify` and CI), then `smoke` after it.
- `smoke` runs after every deploy.
- A new e2e test must justify more than 5 seconds.
