# Coding standards

Judgement calls that no check can make. Everything a check *can* decide lives in a check:
`.oxlintrc.json`, `scripts/lint/tawi.js`, `tsconfig.json` and the test suite. If a rule below
becomes checkable, make it a check and delete it here. If this file and a check disagree, the
check is right and this file is stale.

Run the checks with `mise run lint`, `mise run typecheck` and `mise run format:check`; `mise run ci`
runs all three plus the tests.

## Errors and results

**A computation that reports failure as data returns `Result.Result<A, E>` from `effect`.** Not a
local `{ ok, value }`, not a tuple, not `undefined` on failure. Domain commands, sync mapping, the
app's form and change helpers all use it; tests read it with `Result.isSuccess`,
`Result.isFailure` and `Result.getOrThrow`.

**`E` is a named type owned by one module.** `RuleViolation[]` in `packages/domain/src/rules.ts`,
`WriteError` in `packages/sync/src/mapping.ts`, `DraftErrors` in `apps/app/src/data/person-draft.ts`.
Compose those types when a caller can face more than one source of refusal — `Refusal` in
`apps/app/src/data/tree-session.ts` is `RuleViolation | WriteError | { code: 'view-only' }` — and
never re-type the codes by hand, because a retyped union silently drops fields such as
`newer-schema`'s `version`.

**Pick the cheapest mechanism that the caller can actually branch on, in this order:**

1. `Result` when the failure is an ordinary answer the caller inspects (a refused rule, an invalid
   date, a frame that will not decode).
2. A tagged value `{ code: '…' }` when the failure crosses a boundary and must survive
   serialisation. `{ code: 'bad-frame' }` from `decodeServerMessage` is the model: the socket
   client closes and re-syncs, the Durable Object closes with 1008.
3. `Data.TaggedError` when the failure happens inside an Effect fibre and has to flow through the
   error channel. `Disconnected` in `packages/sync/src/engine/client.ts` is the model.
4. A thrown `Error` when the code is called from code that throws and cannot branch. Crypto stays
   here on purpose: `packages/crypto` has no Effect dependency, so it stays portable, and the app
   converts `CryptoError` to whatever its caller needs at the edge.

**Do not convert a throw into a Result merely to look consistent.** Convert where the caller has
to branch, not inside the thing that throws. The Worker's HTTP handlers throw
`HttpApiError.Problem` subclasses and are separated with `catchTags`; that is the same discipline
expressed in Effect's error channel, and wrapping it in `Result` would only add a layer.

**Read failures from the typed channel.** Screens catch promises, so their errors arrive as
`unknown`; `refusal()` in `apps/app/src/account/api.ts` is the one place allowed to look at `_tag`
on an untyped value. Everywhere the error type is known, use `Effect.tapError` or a typed catch.

## Vocabulary

**One module owns each list of codes.** Do not start a second union that restates another module's
codes. If a caller needs a subset, compose with a union or a pick, not a copy.

`RuleViolation` (`packages/domain/src/rules.ts`, 16 codes) and `ReviewIssueKind`
(`packages/domain/src/validate.ts`, 22 codes) share 12 code strings on purpose: a violation blocks
a write, an issue is a "please review" card computed after sync and never stored. Merging them
would make every review kind a legal write refusal. The duplication is accepted; a *third* copy is
not. If the overlap grows, extract the shared vocabulary into one module and let both unions
reference it.

## Package boundaries

- `packages/crypto` has no Effect dependency and must stay portable. Enforced: importing `effect`
  there is a lint error.
- `apps/api` never decrypts, so it may import only `@tawi/crypto/wire`. Enforced: lint.
- `packages/api-contract` ships to the browser, so no server-only or crypto packages. Enforced:
  lint.
- A package may import another package's public entry point only, never `…/src/…`. Judgement, no
  check: the exports map enforces it at runtime but not in a monorepo typecheck.

## Where a check already decides

| Rule | Check |
| --- | --- |
| A local `{ ok: true } \| { ok: false }` union instead of `Result` | `tawi/no-local-result` (lint) |
| Reading `_tag` off an untyped error | `tawi/no-tag-sniff` (lint) |
| `effect` imported into crypto | `no-restricted-imports` (lint) |
| `@tawi/crypto` imported into the API | `no-restricted-imports` (lint) |
| Server-only packages imported into `api-contract` | `no-restricted-imports` (lint) |
| `eval` or `new Function` in the app (CSP) | `no-restricted-globals` (lint) |
| First-load JavaScript over budget | `scripts/check-bundle.mjs` (build) |
| Result handling in tests | `Result.isSuccess` / `Result.isFailure`; a `.ok` access no longer typechecks |
