# Tawi

*Know your people.*

Tawi (Swahili for "branch") is a private family-tree app. You build your family tree, share it with the relatives you choose, and find out how you are related to people in other trees shared with you. Everything is encrypted on your device, so nobody, including us, can read a tree unless its owner shared it with them.

It is an installable web app (PWA) that works offline. The server runs on Cloudflare Workers and stores only ciphertext.

Status: early development. See [docs/BRIEF.md](docs/BRIEF.md) for the decisions and [docs/delivery/roadmap.md](docs/delivery/roadmap.md) for the plan.

## Layout

| Path | Package | What it is |
|---|---|---|
| `apps/app` | `@connections/app` | React + Vite PWA |
| `apps/api` | `@connections/api` | Cloudflare Worker: Hono API, sync, and the app's static assets |
| `apps/site` | `@connections/site` | Astro marketing site |
| `packages/crypto` | `@connections/crypto` | libsodium wrapper, keys and envelopes |
| `packages/domain` | `@connections/domain` | Family graph types, validation, relationship finder, name search |
| `packages/sync` | `@connections/sync` | Yjs document per tree, encrypted updates, protocol types |
| `packages/print-templates` | `@connections/print-templates` | On-device PDF templates |
| `e2e` | `e2e` | Playwright tests |

"Connections" is the internal codename, which is why the packages use the `@connections` scope.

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
mise run test:e2e     # builds, starts wrangler dev, runs Playwright
mise run ci           # all of the above
```

`mise tasks` lists every task.

## Licence

[MIT](LICENSE)
