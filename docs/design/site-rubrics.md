# Rubrics for the Tawi site

A change to `apps/site` passes when every row passes. **[test]** rows are checked by
`apps/site/test`; the rest need a person or a reviewer looking at the rendered page.

## Who the page is for

1. **The keeper** (primary): deciding whether building the record is worth the effort.
2. **A relative who was sent a link** (second): checking what they are being asked and whether it is safe.

When the two compete for space, the keeper wins. The relative still gets a way in from the first screen.

## Messaging

In this order. PRODUCT.md "Positioning" holds the same order.

| # | The visitor should believe | Proof on the page |
|---|---|---|
| 1 | I can find out who someone is to me | The app's answer, with the path |
| 2 | This is worth starting now | What elders know goes with them |
| 3 | It fits my family as it is | The app's own tree, with several households |
| 4 | I do not have to know it all myself | A relative answers from a link |
| 5 | Only the people we choose can see it | Who can open it, and what happens if the phone is lost |
| 6 | An older person can use it | Simple mode, shown |

## Copy

| Rule | Instead of | Write |
|---|---|---|
| No slogan cadence: rows of fragments, "X. Not even Y.", three-beat lines | "One father. Three houses. Every child in their place." | A plain sentence with a subject and a verb **[test]** |
| Nothing that ranks or judges families | "real families", "broken", "complicated" | Name the case: "two wives", "adopted" **[test]** |
| No gossip framing of privacy | "Inheritance, second households and old quarrels" | "Some family matters are private" |
| No internal words in the page's own sentences (pictures of the app show what the app says) | "keeper", "the record", "ciphertext", "sync" | "you", "your family" **[test]** |
| The app's words for the app's things | "family unit", "branch node" | "house", "recovery page", "Simple mode" |
| Claim only what the app does today | "Any change can be taken back" | Say the limit, or leave the claim out |
| One idea per sentence, mostly under 18 words | | |
| The tagline appears as the headline and at most once more | a tagline strip under every block | **[test]** |
| Show before telling: a paragraph that describes a screen is replaced by the screen | | |
| Invented people are marked as invented, once, near the first picture | | **[test]** |

"End-to-end encrypted" may appear once, in the questions, because people search for it and check for it.

## Design

| Check | Pass when |
|---|---|
| Product on screen | The first phone screen shows real app UI; every section but the questions and the closing band has a real screen |
| Same family | Every picture shows one invented family, so the page reads as one story |
| Truthful pictures | Pictures are drawn by `mise run screens` from the app; no hand-built imitation of a screen |
| Readable pictures | Text inside a picture is legible at the size shown on a 390px phone, or the picture is cropped until it is |
| Brand | Tokens and fonts from `@tawi/tokens`; DESIGN.md rules hold or are changed there on purpose |
| Hierarchy | A visitor who reads only headings and looks at pictures can say what Tawi does |
| No template shapes | No three-column feature grid as the page's backbone, no eyebrow labels, no section numbers without a sequence |
| Impeccable | `impeccable detect` has no unexplained finding; critique scores at least 32/40 |

## Quality

| Check | Pass when |
|---|---|
| Accessibility | axe finds nothing at 390 and 1280, light and dark; one `h1`; headings in order; landmarks |
| Text and targets | Body text at least 18px and follows the browser's font size; targets at least 48px; no sideways scroll at 320px or at 200% zoom |
| Pictures | Every content picture has alt text saying what it shows; width and height set **[test]** |
| Motion | None that blocks reading; `prefers-reduced-motion` respected |
| No script | The site ships no JavaScript of its own, and the CSP in `_headers` stays `default-src 'none'` |
| Weight | On a phone, first view under 250 kB transferred; the whole page under 900 kB |
| Audit | `impeccable audit` at least 17/20 |

## Search and answer engines

| Check | Pass when |
|---|---|
| Title and description | Say "family tree" and what it does, under 60 and 160 characters **[test]** |
| Link preview | Open Graph and Twitter tags with an absolute 1200×630 picture **[test]** |
| Canonical | Every page names its own URL **[test]** |
| Structured data | `SoftwareApplication` and `FAQPage` JSON-LD that match the visible words **[test]** |
| Questions | Written as people ask them; each answer stands alone in its first sentence |
| Crawlers | `sitemap.xml`, `robots.txt` naming it, and `llms.txt` |
| No tracking of behaviour | The app carries no third-party script, injected ones included. The landing page is compressed; its CSP blocks anything Cloudflare adds |

## Flows

| Who | Arrives | Must be able to | Ends at |
|---|---|---|---|
| Keeper | search, a friend | Say what Tawi does after one screen; see the answer, the tree and the privacy promise | **Start your family** → app `/welcome` |
| Relative with a link | a message, then the site | Find "someone sent me a link" on the first screen; learn whether they need an account | Back to their link, or Help |
| Older person, on a relative's phone | shown the page | Read it at large text without sideways scrolling | Asks the relative to start |
| Returning user | the home page | Reach the app and Help without scrolling | App or Help |
