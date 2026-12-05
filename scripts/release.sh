#!/usr/bin/env bash
# Deploys what CI has passed: clean main, HEAD pushed, CI green on this SHA, deploy, smoke.
#   mise run release -- [--dry-run]
# --dry-run runs every check and finds the CI run, but neither waits for it nor deploys.
set -euo pipefail

dry=0
[ "${1:-}" = "--dry-run" ] && dry=1

cd "$(git rev-parse --show-toplevel)"
die() { echo "RELEASE FAIL $*" >&2; exit 1; }

[ "$(git branch --show-current)" = main ] || die "not on main (on $(git branch --show-current))"
[ -z "$(git status --porcelain)" ] || die "the working tree is not clean:$(printf '\n'; git status --short)"
git fetch -q origin main
sha=$(git rev-parse HEAD)
git merge-base --is-ancestor "$sha" origin/main || die "HEAD ${sha:0:7} is not pushed to origin/main"

# The workflow ignores docs-only pushes, so look for the run a few times before giving up.
run_id=""
for _ in $(seq 1 12); do
  run_id=$(gh run list --workflow CI --commit "$sha" --json databaseId --jq '.[0].databaseId // empty')
  [ -n "$run_id" ] && break
  sleep 10
done
[ -n "$run_id" ] || die "no CI run for ${sha:0:7}. Docs-only pushes skip CI: push a code change or run the workflow by hand."

if [ "$dry" = 1 ]; then
  status=$(gh run view "$run_id" --json status,conclusion --jq '.status + "/" + (.conclusion // "-")')
  echo "RELEASE DRY-RUN ok ${sha:0:7}: CI run $run_id is $status; would deploy app and site, then smoke"
  exit 0
fi

echo "Waiting for CI run $run_id on ${sha:0:7}"
gh run watch "$run_id" --exit-status --interval 15 || die "CI did not pass on ${sha:0:7}; nothing was deployed"

mise run deploy:app
mise run deploy:site
if ! mise run smoke; then
  die "smoke failed on production after deploying ${sha:0:7}. Roll back with: pnpm --filter @tawi/api exec wrangler rollback --env production"
fi
echo "RELEASE PASS ${sha:0:7}"
