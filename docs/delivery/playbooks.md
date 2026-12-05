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
3. Before migrations, bookmark D1 Time Travel: `pnpm --filter @tawi/api exec wrangler d1 time-travel info tawi-prod --env production`.
4. If smoke fails after the deploy, roll back with `pnpm --filter @tawi/api exec wrangler rollback --env production`, then investigate.
5. Delete accumulated `smoke-` accounts occasionally.

## Flake triage

1. Reproduce one spec: `pnpm --filter e2e exec playwright test -c flashwright.config.ts --project=webkit --repeat-each=10 --workers=1 tests/<file>.spec.ts`. Do not rerun the whole suite.
2. If the failure comes from your change, fix it.
3. **Quarantine rule:** a test that fails twice for reasons unrelated to the change under test gets `@quarantine` added to its title. The PR gate (`flashwright.config.ts`) skips `@quarantine` on both browsers; the nightly WebKit run (`E2E_FULL=1`) still runs it.
4. Add a row below in the same commit: test, owner, date quarantined. A quarantine lasts 7 days; fix the test or delete it.
5. Do not add retries to the config.

### Quarantined tests

| Test | Owner | Quarantined on |
|---|---|---|
| none | | |

## Test tiers

- Unit tests prove rules.
- Single-phone e2e tests run on chromium and webkit, on every PR.
- `@multi` tests (several phones) run on chromium only in the PR gate. `verify --fast` skips them locally.
- A nightly WebKit job (`.github/workflows/nightly-webkit.yml`) runs everything on WebKit, including `@multi` and `@quarantine`.
- `smoke` runs after every deploy.
- A new e2e test must justify more than 5 seconds.
