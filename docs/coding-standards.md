# Coding standards

Judgement calls that no check can make. Checks live in `.oxlintrc.json`, `scripts/lint/tawi.js`, `tsconfig.json`, `scripts/check-bundle.mjs` and the tests. If a rule here becomes checkable, make it a check and delete it. If this file and a check disagree, the check is right.

## Errors and results

**A computation that reports failure as data returns `Result.Result<A, E>` from `effect`**, never a local `{ ok, value }`, a tuple or `undefined`. Lint catches the local union (`tawi/no-local-result`). Tests read it with `Result.isSuccess`, `Result.isFailure` and `Result.getOrThrow`.

**One module owns each error type `E`.** `RuleViolation` belongs to `packages/domain/src/rules.ts`, `WriteError` to `packages/sync/src/mapping.ts`, `DraftErrors` to `apps/app/src/data/person-draft.ts`. A caller that can face several composes them, as `Refusal` in `apps/app/src/data/tree-session.ts` does. Do not retype the codes: a retyped union silently drops fields such as the `version` of `newer-schema`.

**Pick the cheapest mechanism the caller can branch on, in this order:**

1. `Result`, when the failure is an ordinary answer: a refused rule, an invalid date.
2. A tagged value `{ code: '…' }`, when the failure crosses a boundary and must survive serialisation. Model: `bad-frame` from `decodeServerMessage`.
3. `Data.TaggedError`, inside an Effect fibre. Model: `Disconnected` in `packages/sync/src/engine/client.ts`.
4. A thrown `Error`, when the caller throws too and cannot branch. Crypto stays here, and the app converts `CryptoError` at the edge.

**Do not turn a throw into a `Result` for consistency.** Convert where the caller has to branch. The Worker's handlers throw `HttpApiError.Problem` subclasses and separate them with `catchTags`, which is the same discipline.

**Read failures from the typed channel.** Screens catch promises, so their errors are `unknown`; `refusal()` in `apps/app/src/account/api.ts` is the one place that may look at `_tag` on an untyped value (`tawi/no-tag-sniff`).

## Vocabulary

**One module owns each list of codes.** If a caller needs a subset, pick from the union; do not copy it.

`RuleViolation` (blocks a write) and `ReviewIssueKind` in `validate.ts` (a "please review" card, never stored) share some code strings on purpose: merging them would make every review kind a legal refusal. A third copy is not acceptable.

## Packages

Import another package's public entry point only, never `…/src/…`. Which package may import which is in `architecture/stack.md`.
