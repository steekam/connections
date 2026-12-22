# Landing page redesign, December 2026

Shipped on 22 December 2026 in #71. Rubrics: `docs/design/site-rubrics.md`. Claim evidence: `docs/design/site-claims.md`.

## Order of work

```mermaid
graph LR
  R[Rubrics] --> B[Baseline: critique and audit]
  R --> S[Pictures drawn from the app]
  R --> H[Shared head, SEO files, no injected scripts]
  B --> P[Build the page]
  S --> P
  H --> P
  P --> V[Fresh reviews and fixes] --> D[Docs] --> C[Cleanup]
```

Pictures and the shared `<head>` came first, so the page was built once on real material.

## Scores

| Check | Before | After | Target |
|---|---|---|---|
| Design critique, scaled to 40 | 22.5 | 31.1, then three of the four fixes, not scored again | 32 |
| Technical audit, out of 20 | 14 | 17, then fixes, not scored again | 17 |

## Decisions for your review

### Worth a look before merging

| # | Decision or open point | Why | To change it |
|---|---|---|---|
| 1 | On a phone the tree picture shows all three houses, with text of about 9px. The list under it names everyone at full size | A swipeable full-size tree would start with the third wife's house off screen, which ranks the houses | Ask for the swipeable tree |
| 2 | The page says the first person you invite can change everything, including who sees the family | It is what the app does today | Keep, or soften the app's rule for a first invite and then change the page |
| 3 | The page leads with "how are we related", then privacy, then ease | Privacy and ease answer doubts; they are not the reason to start | `PRODUCT.md`, "Positioning" |
| 4 | The page no longer says "easy enough for grandparents" | No older person has tested it | Test with one, then say it |
| 5 | The site is compressed and lets Cloudflare add its scripts, which the site's CSP blocks. The app keeps `no-transform` on its page (about 1.6 kB uncompressed) | Your call, 22 December: the no-tracking promise is about the app | Allow the analytics script in the site's CSP to count visits |
| 6 | Cloudflare's managed `robots.txt` blocks AI training crawlers and allows search | Your account setting, left as it is | Cloudflare dashboard |
| 7 | `impeccable` usage data is off. I chose the layout without its random draw | Your call | `impeccable telemetry on` |

### Smaller calls

| # | Decision | To change it |
|---|---|---|
| 8 | Kept the Pindo brand and redesigned the page, not the identity | Ask for a new visual world |
| 9 | One invented family (Okello and three wives) runs through every picture | Draw separate examples |
| 10 | A relative with a link gets a door on the first screen and a short panel | Remove the panel |
| 11 | "End-to-end encrypted" appears once, in the questions | Edit `apps/site/src/lib/questions.ts` |
| 12 | The couple check shrank from a section to one question | Ask |
| 13 | Help pictures moved from `public/help` to `src/assets/help`, drawn at twice the size | |
| 14 | Removed the old `proof/2026-12-site` screenshots and the stale microcopy in `docs/brand/positioning.md` | `git restore` |
| 15 | Deleted the seven illustrations nothing showed. Four stay, for empty and error screens | Your call | `git restore` |

### Known gaps, not fixed

- Help pictures stay light in dark mode.
- A browser that requests a missing `/_astro/` file caches the 404 for a year.
- App wording seen in the pictures: [#70](https://github.com/steekam/connections/issues/70).

## Fixed after review

Text now follows the browser's font size in the app and on the site, because the shared tokens are in rem. At the default 16px nothing changes. Checked at 24px (both) and 32px (site); the tree chart keeps its own sizes and zooms.

## Live, 22 December

| Checked | Result |
|---|---|
| Smoke test | 5 of 5. The first run failed because it ran before Cloudflare served the new build ([#72](https://github.com/steekam/connections/issues/72)) |
| App page | No injected script |
| Landing page | Compressed. Cloudflare adds its challenge script, and the site's CSP blocks it |
| Preview tags, `og.png`, sitemap, `llms.txt`, 404 | Served |
| A link pasted into WhatsApp shows the picture | Not checked: needs a person |

CI failed once on two intermittent tests and passed on rerun (#72).
