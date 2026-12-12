#!/usr/bin/env bash
set -euo pipefail

upstream="${1:?Usage: sync.sh UPSTREAM_URL WEB_BRANCH IOS_BRANCH}"
web_branch="${2:?Missing server/web branch}"
ios_branch="${3:?Missing iOS branch}"
summary="${GITHUB_STEP_SUMMARY:-/dev/stdout}"

git check-ref-format "refs/heads/$web_branch"
git check-ref-format "refs/heads/$ios_branch"
if [[ "$web_branch" == "$ios_branch" ]]; then
  echo 'Server/web and iOS branches must differ.' >&2
  exit 1
fi

cleanup() {
  if git rev-parse --verify -q MERGE_HEAD >/dev/null; then
    git merge --abort
  fi
}
trap cleanup EXIT

git fetch --no-tags "$upstream" 'refs/heads/main:refs/remotes/sync-upstream/main'
git fetch --no-tags origin \
  "refs/heads/$web_branch:refs/remotes/origin/$web_branch" \
  "refs/heads/$ios_branch:refs/remotes/origin/$ios_branch"
upstream_revision="$(git rev-parse refs/remotes/sync-upstream/main)"
old_web="$(git rev-parse "refs/remotes/origin/$web_branch")"
old_ios="$(git rev-parse "refs/remotes/origin/$ios_branch")"

{
  printf '## Live branch sync\n\nUpstream main: `%s`\n\n' "$upstream_revision"
} >> "$summary"

prepare() {
  local branch="$1" source="$2" message="$3"
  git switch --detach "refs/remotes/origin/$branch"
  if ! git merge --no-edit -m "$message" "$source"; then
    {
      printf 'Merge conflict in `%s`. Neither remote branch was updated.\n\n' "$branch"
      printf '```text\n'
      git diff --name-only --diff-filter=U
      printf '```\n'
    } >> "$summary"
    echo "::error::Resolve the merge conflict in $branch, then run the sync again."
    return 1
  fi
}

prepare "$web_branch" "$upstream_revision" "Merge upstream main into $web_branch"
new_web="$(git rev-parse HEAD)"
prepare "$ios_branch" "$new_web" "Merge updated server/web branch into $ios_branch"
new_ios="$(git rev-parse HEAD)"

if [[ "$old_web" == "$new_web" && "$old_ios" == "$new_ios" ]]; then
  printf 'Both branches are already up to date.\n' >> "$summary"
  exit 0
fi

# Atomic, ordinary pushes reject concurrent changes without rewriting either branch.
if ! push_result="$(git push --atomic origin \
  "$new_web:refs/heads/$web_branch" "$new_ios:refs/heads/$ios_branch" 2>&1)"; then
  printf '%s\n' "$push_result" >&2
  printf 'Push rejected. Neither remote branch was updated; check for concurrent changes or token permissions.\n' >> "$summary"
  annotation="${push_result//%/%25}"
  annotation="${annotation//$'\r'/%0D}"
  annotation="${annotation//$'\n'/%0A}"
  printf '::error title=Branch push rejected::%s\n' "$annotation"
  exit 1
fi
printf '%s\n' "$push_result"
printf '| Branch | Previous | Updated |\n| --- | --- | --- |\n' >> "$summary"
printf '| `%s` | `%s` | `%s` |\n' "$web_branch" "$old_web" "$new_web" >> "$summary"
printf '| `%s` | `%s` | `%s` |\n' "$ios_branch" "$old_ios" "$new_ios" >> "$summary"
