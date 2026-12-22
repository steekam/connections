# Engineering decisions that the code does not explain

Each entry says what we chose and why, so that nobody "fixes" it by accident. Product decisions are in `../brief.md`. Reasons for the stack are in `../architecture/stack.md`. Delete an entry when it stops being true.

## Dependencies

- **`effect` and `@effect/sql-d1` are pinned to one version and move together.** The HTTP and SQL modules are marked unstable.
- **`@ui-sdk/solid` and `@ui-sdk/core` are pinned exactly** (beta). Their code sits in a chunk loaded with the app, because the library imports its bottom sheet from an idle callback with no `.catch`, and WebKit rejects that import when the page is left early.
- **Bump `@cloudflare/workers-types` with wrangler.** pnpm's minimum release age (one day) blocks the newest daily build.
- **Libraries have no build step.** Each package exports `./src/index.ts`.
- **Lint fixtures are ignored in `.oxlintignore`, not in `.oxlintrc.json`.** A test lints them with `--no-ignore`, which cannot bypass `ignorePatterns`.

## App shell

- **There is no `default` Trusted Types policy**, because it would apply to every string sink on the page. `apps/app/src/pwa/trusted-types.ts` defines `tawi`, for Solid's templates and our own script addresses only. For the same reason the app registers the service worker itself: `virtual:pwa-register` passes a plain string.
- **The offline page is cached as `/`, not `/index.html`.** Workers Static Assets redirects `/index.html`, and the redirect breaks the install.
- **Every lazy screen retries its import once**, then offers a reload. Safari remembers a failed script until the page reloads.
- **First-load JavaScript has a budget** (`scripts/check-bundle.mjs`). The typed API client's share of Effect is about 20 kB. The tree view must stay out of the first load.
- **Keys stay on the main thread**, not in a crypto worker, and there is no automatic lock. "Lock Tawi" reloads the page, which drops them.
- **A phone writes its settings to `localStorage`** and never family data.
- **Passkey sign-up is the default** where the phone supports it. There are no users to migrate yet, so no code handles a change of domain.

## Family data and the finder

- **Removing a person also marks their unions, parent links and same-person links as removed.** Otherwise every removal raises "please check" cards.
- **Undo writes the opposite change.** An undone add carries `undone: true`, so "Recently removed" skips it.
- **The limit of two parents covers birth parents only.** Adoptive, step, foster, guardian and unknown links are extra.
- **The open end of a "before" or "after" date proves nothing.** It raises no card, and someone born "after 1900" with unknown status counts as living.
- **Two phones may each add a birth.** Both stay, "Please check" shows them, and setting the date again keeps one.
- **Two ancestors reached by the same paths need no recorded union** to count as a couple. Otherwise children of unmarried parents come out as "may be half".
- **Step relations need the marriage to overlap the child's life.** Co-wives need marriages that may have overlapped. Unmarried partners get no in-law or step words.
- **`r` is a memoised recursion over every path; at most 8 paths per ancestor are listed.** Listing them all took over a second where small villages intermarry for 12 generations. The finder runs in a worker.
- **The couple check says "Related" up to third cousins** (`CLOSE_RELATIVE_R` = 1/128). An elder should confirm the line.
- **Clan is not inherited from a parent**, because the rule differs between communities.
- **The step-parent words stay** ("your step-mother", "half-brother"; owner, #59).
- **Search keeps particles** such as Ben, Le and Wa and makes them optional, because they are also names.

## Tree view

- **dagre places blocks, not people.** A couple is one block, so partners stand side by side. A person with several partners stands above them, one block per household in rank order.
- **It is not an ARIA tree.** A child has two parents, so tree roles would mislead. Each card is a link that describes its ties, and the list view is the parallel structure.
- **Names open near full size**, so a wide family is panned rather than shrunk.

## Server and sync

- **The tree's Durable Object holds the membership log, key wraps and keyrings**, not D1. It checks and stores a rotation with no `await` between, so no push can slip in. The D1 tables `membership_log`, `tree_key_wraps` and `tree_keyrings` exist but are unused.
- **`authKey` is stored as HMAC-SHA256 under `AUTH_PEPPER`.** Changing the pepper breaks every password sign-in.
- **Workers traces and invocation logs are off**, because both record full URLs, which hold tree ids.
- **Rate limits count per client address**; sign-in guesses, invites and recovery also count per account or invite. Families on one wifi share an address, so telemetry is batched.
- **The phone writes updates in small pieces and never applies a snapshot.** Nothing is pruned (brief 32).
- **An update that continues work this phone never got is refused as incomplete**, not blamed on another phone.
- **After `work-left-out` or `history-conflict`, the app must call `rebuild()` and reconnect.** The engine does not do it alone.
- **An app that gains details access calls `settleDetails` after catching up**, to move what an editor without access could not.
- **A shared tree syncs in one tab.** A second tab shows the stored copy, read-only.
- **The account vault's format gets no new field.** Its decoder rejects trailing bytes, so an older phone could not open it. New per-link data goes in its own sealed record.

## Relatives' answers

- **An answer only creates new people.** "Same person?" is asked at review.
- **A `form` suggestion is proposed by the keeper's account**, with the typed name as evidence, and goes to the `details-inbox`, which viewers cannot read.
- **The server learns nothing about whom a link concerns.** The key and first name travel after the `#`.

## Tests and CI

- **New e2e files that do not test offline use stub `register()`**, as `tree.spec.ts` does. Many contexts installing the service worker at once make WebKit's offline test hang.
- **`failFastWhenIdle` is off.** Flashwright gave up on unlocks that were still stretching the password.
- **Unit tests run with `--no-sort`; builds do not**, because `apps/api` reads `apps/app/dist`.
- **WebKit has no virtual passkey**, so passkey tests run on Chromium only. libsodium cannot load in workerd, so Durable Object tests use random ciphertext.
- **On phones, tests choose from the header menu with the keyboard.** A scripted tap during the sheet's slide is lost.
- **Each test registers a real account from a random `cf-connecting-ip`**, so rate limits do not trip.
- **No GitHub job runs on a schedule** (user, 2026-12-09). Nothing reports an outage, and timing suites run by hand.

## Owner decisions after the design pass (2026-12)

- Simple mode keeps all four tabs and the tree. It opens Family as a list and adds search, "How are we related?" and the notices to Home (#67).
- Welcome shows a thread, not portraits (#61).
- "Send reports" starts on at sign-up, and nothing is sent until the person continues (#60).
- Email goes out only when an alert threshold is crossed. There is no daily summary.
- The signed-manifest check on updates is not worth it yet (#40 says when to revisit).
