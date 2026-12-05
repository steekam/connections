#!/usr/bin/env bash
# Typecheck and test the packages changed since the branch point. On main the base is origin/main,
# because main compared with itself selects nothing.
set -euo pipefail
cd "$(git rev-parse --show-toplevel)"

if [ "$(git branch --show-current)" = main ]; then
  base=origin/main
else
  base=$(git merge-base HEAD "$(git rev-parse --verify --quiet origin/main || echo main)")
fi

count=$(pnpm --filter "...[$base]" list --json --depth -1 | jq length)
if [ "$count" = 0 ]; then
  code=$(git diff --name-only "$base" -- apps packages e2e | wc -l | tr -d ' ')
  if [ "$code" != 0 ]; then
    echo "check FAIL: $code files changed under apps/, packages/ or e2e/ since ${base:0:9}, but no package is in scope" >&2
    exit 1
  fi
  echo "check: no package changed since ${base:0:9}; only format and lint ran"
  exit 0
fi
echo "check: $count packages changed since ${base:0:9}"
pnpm --no-sort --filter "...[$base]" typecheck
pnpm --no-sort --filter "...[$base]" test
