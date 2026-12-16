# Docs

Start with `brief.md` for the decisions and `handover.md` for where the build stands.

| Path | What it holds |
| --- | --- |
| `brief.md` | Product brief and decision log. Numbered decisions win over every other doc |
| `handover.md` | Status after the live proof run: what is live, what to fix first, what is owed |
| `coding-standards.md` | Conventions no check can make, and the checks that do exist |
| `architecture/` | `domain-model.md`, `data-schema.md`, `crypto-design.md`, `crypto-reviews.md`, `threat-model.md`, `search-and-matching.md`, `stack.md`, `telemetry.md`, `telemetry-audit.md`, `voice-and-ai.md` |
| `product/` | `mvp-scope.md`, `screens.md`, `recovery-and-backup-screens.md`, `use-cases.md`, `workflows.md`, `client-feedback-2026-12.md` |
| `brand/` | `identity.md`, `positioning.md`, `naming.md`, `illustrations.md`, tokens and the brand board |
| `design/` | Index to `DESIGN.md`, the token source and the current screens, plus a list of past design decisions |
| `delivery/` | `roadmap.md`, `decisions-log.md`, `deployment.md`, `repo-layout.md`, and the proof run and the December 2026 reviews under `proof/` |
| `research/` | Competitors, gaps and ideas borrowed, the evidence behind the brief |

House rules for this folder: kebab-case filenames; one topic per file; a doc that describes the
code must match the code or be deleted; point-in-time reports live under `delivery/proof/<date>/`.
