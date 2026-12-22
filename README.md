# Tawi

*Know your people.*

Tawi (Swahili for "branch") is a private family-tree app. You build your family tree, share it with the relatives you choose, and find out how you are related to people in other trees shared with you. Everything is encrypted on your device, so nobody, including us, can read a tree unless its owner shared it with them.

It is an installable web app (PWA) that works offline. The server runs on Cloudflare Workers and stores only ciphertext.

Status: live, before public launch. Start at [docs/](docs/README.md): the decisions are in
[docs/brief.md](docs/brief.md) and the current state is in [docs/handover.md](docs/handover.md).

## Layout

| Path | Package | What it is |
|---|---|---|
| `apps/app` | `@tawi/app` | SolidJS + Vite PWA |
| `apps/api` | `@tawi/api` | Cloudflare Worker: Effect HTTP API, sync, and the app's static assets |
| `apps/site` | `@tawi/site` | Astro marketing site |
| `packages/crypto` | `@tawi/crypto` | libsodium wrapper, keys and envelopes |
| `packages/domain` | `@tawi/domain` | Family graph types, validation, relationship finder |
| `packages/search` | `@tawi/search` | On-device name search, spelling variants and fuzzy matching |
| `packages/api-contract` | `@tawi/api-contract` | The HTTP API contract shared by the app and the Worker |
| `packages/sync` | `@tawi/sync` | Yjs document per tree, encrypted updates, protocol types |
| `packages/tokens` | `@tawi/tokens` | Colour and type tokens and fonts, shared by the app and the site |
| `packages/telemetry` | `@tawi/telemetry` | Events and errors with an allow-list, so no family data leaves the phone |
| `packages/print-templates` | `@tawi/print-templates` | On-device PDF templates (stub; printing is not built yet) |
| `packages/illustrations` | `@tawi/illustrations` | Drawings for empty and error screens |
| `e2e` | `e2e` | Flashwright tests (Chromium and WebKit) |

"Connections" is the internal codename, and the packages use the `@tawi` scope.

## Run it

You need [mise](https://mise.jdx.dev). It installs Node 24 and pnpm from `mise.toml`.

```sh
mise install
mise run install      # pnpm install --frozen-lockfile
mise run dev          # app on Vite, API on wrangler dev (http://localhost:8787)
```

Checks:

```sh
mise run format:check
mise run lint
mise run typecheck
mise run test         # unit tests in every package
mise run build        # builds every app and writes dist-manifest.json
mise run test:e2e     # builds, starts wrangler dev, runs Flashwright
mise run verify       # the full gate on free ports; --fast, --affected (docs/delivery/playbooks.md)
mise run hooks:install # pre-push runs verify --fast --affected
mise run ci           # all of the above
```

Before the first `test:e2e`, download the browsers: `pnpm --filter e2e exec playwright install chromium webkit`.

`mise tasks` lists every task.

## Licence

[MIT](LICENSE)
