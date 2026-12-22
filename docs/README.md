# Docs

Read `handover.md` first, then only what your task needs. Design rules are in the root `DESIGN.md`, product facts in `PRODUCT.md`.

| Doc | Read it when |
|---|---|
| `brief.md` | You need a decision. Its numbered decisions win over every other doc |
| `handover.md` | You start work: what is live, untested, missing, and waiting on the owner |
| `coding-standards.md` | You write code |
| **Architecture** | |
| `architecture/stack.md` | You choose where code goes, or add a dependency or a test |
| `architecture/crypto-design.md` | You touch keys, sharing, invites, recovery or backups |
| `architecture/threat-model.md` | You change what the server sees, or write a privacy claim |
| `architecture/trusted-recovery.md` | You work on, or review, recovery through trusted people |
| `architecture/crypto-reviews.md` | A comment cites a finding such as `H1` or `F7` |
| `architecture/data-schema.md` | You change sync, storage, photos, form links or server tables |
| `architecture/domain-model.md` | You change people, relationships, suggestions or the finder |
| `architecture/search-and-matching.md` | You change name search or same-person matching |
| `architecture/telemetry.md` | You add an event, an attribute or an error report |
| `architecture/backup-and-recovery-plan.md` | You build backup to a user's own cloud (not built) |
| `architecture/voice-and-ai.md` | You build voice entry (not built) |
| **Delivery** | |
| `delivery/playbooks.md` | You run, test, release, read telemetry or answer an alert |
| `delivery/deployment.md` | You change Cloudflare setup, headers, secrets or email |
| `delivery/decisions-log.md` | You wonder why something technical was done this way |
| **Product** | |
| `product/screens.md` | You add or change a screen |
| `product/workflows.md` | You change sign-up, inviting, recovery or adding a phone |
| `product/recovery-and-backup-screens.md` | You change Ways back in, sign-in help or downloads |
| `product/use-cases.md` | You need the users and the family shapes to support |
| `product/costs-2026-12.md` | Someone asks what hosting costs. Written for the client |
| `product/pricing-notes-2026-12.md` | You discuss what to charge |
| `research/genealogy-apps.md` | You plan a feature other products have, or GEDCOM export |
| **Brand and design** | |
| `brand/positioning.md` | You write copy: who it is for, voice, words to use |
| `brand/identity.md` | You use the mark or change a typeface |
| `brand/naming.md` | You work on the trademark or domains |
| `brand/illustrations.md` | You use or redraw an illustration |
| `design/site-rubrics.md` | You change the landing page |
| `design/site-claims.md` | You add a claim to the landing page, or change a feature it claims |
| `design/screens/` | You want pictures of the current app (`mise run screens` redraws them) |
| `guides/` | Never edit: `mise run guides` builds these from `apps/site/src/guides` |

House rules: kebab-case filenames; one topic per file; a doc that describes the code must match it or be deleted. When a report or plan is done, move what still matters into the docs above and delete it. Git history keeps the rest.
