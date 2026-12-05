#!/usr/bin/env bash
# Merges every local feat/*, fix/*, design/* and lab/* branch that is not in main into a scratch
# branch in a temporary worktree, then runs verify there. Your checkout is never touched.
#   mise run integrate -- [--only a,b] [verify flags such as --fast]
# --only takes branch names, with or without their feat/ fix/ design/ lab/ prefix.
set -uo pipefail

only=""
verify_args=()
while [ $# -gt 0 ]; do
  case "$1" in
    --only) only="$2"; shift 2 ;;
    --only=*) only="${1#--only=}"; shift ;;
    *) verify_args+=("$1"); shift ;;
  esac
done

root=$(git rev-parse --show-toplevel)
cd "$root"
base=main
stamp=$(date +%Y%m%d-%H%M%S)
scratch="integrate/$stamp-$$"
tree=$(mktemp -d "${TMPDIR:-/tmp}/integrate.XXXXXX")

cleanup() {
  git worktree remove --force "$tree" >/dev/null 2>&1 || rm -rf "$tree"
  git branch -D "$scratch" >/dev/null 2>&1 || true
  git worktree prune
}
trap cleanup EXIT

branches=()
while IFS= read -r branch; do
  git merge-base --is-ancestor "$branch" "$base" && continue
  if [ -n "$only" ]; then
    wanted=0
    IFS=',' read -ra names <<< "$only"
    for name in "${names[@]}"; do
      if [ "$branch" = "$name" ] || [ "${branch#*/}" = "$name" ]; then wanted=1; fi
    done
    [ "$wanted" = 1 ] || continue
  fi
  branches+=("$branch")
done < <(git for-each-ref --format='%(refname:short)' 'refs/heads/feat/*' 'refs/heads/fix/*' 'refs/heads/design/*' 'refs/heads/lab/*')

if [ ${#branches[@]} -eq 0 ]; then
  echo "INTEGRATE PASS nothing to merge: every matching branch is already in $base"
  exit 0
fi

git worktree add -q -b "$scratch" "$tree" "$base" || exit 2
merged=()
conflicts=()
for branch in "${branches[@]}"; do
  if git -C "$tree" merge --no-ff --no-edit -q "$branch" >/dev/null 2>&1; then
    merged+=("$branch")
  else
    files=$(git -C "$tree" diff --name-only --diff-filter=U | paste -sd, -)
    conflicts+=("$branch ($files)")
    git -C "$tree" merge --abort >/dev/null 2>&1 || git -C "$tree" reset -q --hard HEAD
  fi
done

echo "merged:    ${merged[*]:-none}"
echo "conflicts: ${conflicts[*]:-none}"

verdict=PASS
line="verify skipped: nothing merged"
if [ ${#merged[@]} -gt 0 ]; then
  log="$tree/integrate-verify.log"
  (
    cd "$tree"
    export MISE_TRUSTED_CONFIG_PATHS="$tree"
    mise trust -q "$tree/mise.toml" >/dev/null 2>&1 || true
    pnpm install --frozen-lockfile --offline >/dev/null 2>&1 || pnpm install --frozen-lockfile >/dev/null 2>&1
    mise run verify -- ${verify_args[@]+"${verify_args[@]}"}
  ) 2>&1 | tee "$log" | grep --line-buffered -E '^VERIFY |^\[verify\]' 
  line=$(grep -E '^VERIFY ' "$log" | tail -1)
  case "$line" in "VERIFY PASS"*) ;; *) verdict=FAIL ;; esac
  # The log lives in the scratch worktree; keep a copy next to the other verify logs.
  mkdir -p "$root/.wrangler/verify" && cp "$log" "$root/.wrangler/verify/integrate-$stamp.log"
  kept="$root/.wrangler/verify/integrate-$stamp.log"
fi
[ ${#conflicts[@]} -gt 0 ] && verdict=FAIL

echo "INTEGRATE $verdict merged ${#merged[@]}, conflicts ${#conflicts[@]}: ${line:-no verify line}"
[ -n "${kept:-}" ] && echo "integrate log (the scratch worktree is gone): $kept"
[ "$verdict" = PASS ]
