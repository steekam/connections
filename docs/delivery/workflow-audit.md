# Workflow audit: build, verify, deploy (2026-12-05)

Sources: the orchestrator transcript (11-28 to 12-05: 354 shell commands, 52 worker briefs), 60 commits, 40 Actions runs, `mise.toml`, `ci.yml`, `flashwright.config.ts`.

## Friction, ranked

| # | Friction | Cost each time | How often | Evidence |
|---|---|---|---|---|
| 1 | Two branches pass alone and break together; only the full e2e on `main` finds it | 1–3 h | Parallel workers touching sync or the tree | Phase 1 + matching: six chromium failures at 18:09, fixed 20:49 |
| 2 | Deploy runs before CI finishes | A broken release | 3 of 3 merges on 12-05 | Deploys at 16:42 and 17:43; WebKit CI failed at 16:47 and 17:49 |
| 3 | WebKit multi-phone e2e flakes; triage reruns the whole suite | 5–20 min | 3 of 13 CI runs; local reruns of 2, 3 and 5 times | Runs 47543601029 and 47549539810 |
| 4 | Ports and orphaned `wrangler`/`workerd` processes | 2–10 min | 20 hand-picked `E2E_PORT` values (8911–8958) | `Address already in use (localhost:8935)` at 20:24; five orphan PIDs killed at 06:23 |
| 5 | Local e2e hits a stale build or another worktree's server | A false result and a rebuild | Each local run without `CI=1` | `reuseExistingServer: !process.env.CI` reuses whatever holds :8787 |
| 6 | CI failures found days after the push | 6 days of red `main` | 4 runs (11-29 ×2, 12-03, 12-05) | Exit 127 in `format:check`, fixed in `d3eab47` |
| 7 | The orchestrator re-runs everything a worker already ran | 5–8 min per merge | ~12 merges | Each merge re-ran install, lint, typecheck, test, build, e2e |
| 8 | Waiting uses `sleep` loops | Idle time | 10 `sleep` commands | `t3_background_wait` called with a wrong argument |
| 9 | Deploy rebuilds everything; live check is manual | 50–66 s normally, 296 s once, plus 1–3 min of `curl` | ~8 deploys | `sleep 90; curl …` and a 30 × 6 s health loop |
| 10 | `mise run check` does nothing on `main` | A false "pass" | Every run on `main` | `--filter "...[main]"` reported "Scope: 0 of 12 workspace projects" at 16:42 |
| 11 | Worker debris lands in the main checkout | Risk of a confusing failure | Now | Untracked `e2e/tests/zz-debug.spec.ts` runs in the full suite |

## Tooling to build

1. **`mise run verify`** (`scripts/verify.mjs`). Rebuilds when `dist` is older than the sources, picks a free port pair, sets `CI=1`, records its PIDs in `.wrangler/verify-<port>.pid` and kills only those, runs affected or `--full` tests, and prints: `VERIFY PASS chromium 68/68 webkit 61/61 3m12s <sha>`. Removes items 4, 5, 10. Saves 5–10 min per loop.
2. **Fix `check` on `main`.** Use `...[origin/main]` or `...[HEAD~1]`, and fail when no project is in scope. Saves one false pass per day.
3. **`mise run integrate`** (`scripts/integrate.sh`). Branches `integrate/<date>` from `main`, merges every open `feat/*` and `fix/*` branch, runs `mise run verify --full`, then deletes the branch. Run it whenever two workers are active. Saves 1–3 h per semantic conflict (item 1).
4. **`mise run release`.** Runs `gh run watch` on the pushed SHA with `--exit-status`, deploys only on green, then runs `mise run smoke`. Saves a broken release (item 2).
5. **`mise run smoke`** (`e2e/smoke.spec.ts` plus a project with `baseURL: https://app.tawi.steekam.me`). Checks health, landing, Help, that the live `index-*.js` matches `dist-manifest.json`, and one throwaway sign-up. Replaces the `curl` loops and most of the proof run. Saves 2–5 min per deploy.
6. **Split deploy.** Add `deploy:app` and `deploy:site` tasks that skip `build` when `dist-manifest.json` matches `HEAD`, and add `--yes`/`CI=1` inside the task. Saves 30 s–4 min per deploy.
7. **E2E speed.** Run `--shard=1/2` and `--shard=2/2` for chromium in CI. Locally, `verify` starts its own server once and reuses only that. Saves ~1.5 min per CI run.
8. **Pre-push hook** (`.githooks/pre-push` → `mise run ci`). Saves days of red `main` (item 6).

## Playbooks to write (in `docs/delivery/playbooks/`)

- **`worker-brief.md`:** branch, owned files, `mise run verify --full`, done = two consecutive `VERIFY PASS` lines pasted in the final message; no stray specs or servers; rebase on `main` first.
- **`merge-and-verify.md`:** merge, run `mise run verify` (affected), and run `--full` only when sync, the tree or `e2e/` changed. Trust a pasted `VERIFY PASS` for the same SHA.
- **`deploy-and-smoke.md`:** push, then `mise run release`. Bookmark D1 Time Travel before migrations; `wrangler rollback` if smoke fails.
- **`flake-triage.md`:** reproduce with `--repeat-each=10 --workers=1` on one spec. Quarantine with `@quarantine`, which CI skips and a nightly job runs. Each quarantine has an owner and a 7-day limit.
- **`test-tiers.md`:** unit tests prove rules; single-phone e2e runs in both engines; `@multi` on chromium only; smoke after every deploy. A new e2e test must justify more than 5 s.

## What not to do

- Do not deploy from a SHA that CI has not passed.
- Do not keep `reuseExistingServer: !process.env.CI`; it is why local runs hit stale servers.
- Do not `pkill wrangler` or `pkill workerd`. That kills other workers' servers.
- Do not rerun the whole e2e suite to triage one flake.
- Do not add retries globally. They would have hidden the 12-05 WebKit tap bug.
- Do not grow WebKit coverage of multi-phone tests until the flakes are fixed.
