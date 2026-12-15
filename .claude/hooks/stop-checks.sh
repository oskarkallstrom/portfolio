#!/bin/bash
# Stop hook. Each time Claude tries to finish, it runs the fast checks. If one fails,
# exit code 2 sends the output back to Claude, which fixes the cause and tries again.
# After three blocks in a row it lets Claude stop and report the failure, and it doesn't block
# again until something changes. A pass resets the count, and so does the first stop of a new turn.
# Only fast, free checks belong here. Slow tests, browser tests and evals stay in CI.
input=$(cat)
cd "$CLAUDE_PROJECT_DIR" || exit 0
# Only on the owner's own branches: the checks run the checked-out code (package.json's scripts,
# the config files). A detached HEAD, or a repo git can't read, has no branch and is skipped too.
branch=$(git symbolic-ref --quiet --short HEAD 2>/dev/null) || exit 0
case $branch in main | claude/*) ;; *) exit 0 ;; esac
# Skip when the tools are missing: a failed or cut-short install leaves node_modules empty or partial.
for tool in eslint prettier astro; do
  [ -x "node_modules/.bin/$tool" ] || exit 0
done
# What the working tree holds: the commit, the changes to tracked files, and each untracked file's
# name and contents. No state when `git rev-parse HEAD` fails or sha256sum is missing, so the checks
# then run at every stop. `--` keeps a file name that starts with "-" from being read as an option.
state=
if command -v sha256sum >/dev/null && head=$(git rev-parse --verify --quiet HEAD 2>/dev/null); then
  state=$( { echo "$head"; git diff HEAD; git ls-files --others --exclude-standard -z | xargs -0 -r sha256sum --; } 2>/dev/null | git hash-object --stdin )
fi
stamp=node_modules/.stop-checks-ok
failed_file=node_modules/.stop-checks-failed
blocks_file=node_modules/.stop-checks-blocks
if [ -n "$state" ]; then
  # Nothing has changed since the checks last passed.
  if [ "$(cat "$stamp" 2>/dev/null)" = "$state" ]; then
    rm -f "$blocks_file"
    exit 0
  fi
  # Nothing has changed since Claude was let stop after three blocks: that failure was reported.
  # Once something has changed, that release is over, even if the tree later comes back to that state.
  [ "$(cat "$failed_file" 2>/dev/null)" = "$state" ] && exit 0
fi
rm -f "$failed_file"
run_checks() {
  npm run --silent lint || return 1
  npm run --silent format:check || return 1
  npm run --silent typecheck || return 1
}
if out=$(run_checks 2>&1); then
  if [ -n "$state" ]; then echo "$state" > "$stamp"; else rm -f "$stamp"; fi
  rm -f "$blocks_file" "$failed_file"
  exit 0
fi
# stop_hook_active is false on the first stop of a turn, so a count left by an interrupted turn starts over.
# Only an explicit false resets it: if the field is missing, the count still ends the loop.
echo "$input" | grep -Eq '"stop_hook_active" *: *false' && rm -f "$blocks_file"
blocks=$(cat "$blocks_file" 2>/dev/null)
case $blocks in '' | *[!0-9]*) blocks=0 ;; esac
# Without a state (git can't read HEAD), nothing can tell whether something changed, so the next turn
# is checked as before and the messages don't promise otherwise.
until_change=
[ -n "$state" ] && until_change=" The hook won't block again until something changes."
if [ "$blocks" -ge 3 ]; then
  # Three blocks in a row: let Claude stop. The third block told it to report the failure.
  # Remember the failing state, so later stops aren't blocked until something changes.
  rm -f "$blocks_file"
  if [ -n "$state" ]; then echo "$state" > "$failed_file"; fi
  echo "{\"systemMessage\": \"The fast checks still fail after three tries, so Claude was allowed to stop. Its last reply should say which check fails.$until_change\"}"
  exit 0
fi
blocks=$((blocks + 1))
echo "$blocks" > "$blocks_file"
if [ "$blocks" -lt 3 ]; then
  echo "The fast checks failed (block $blocks of 3). Fix the cause, not the check, then finish." >&2
else
  echo "The fast checks failed again (block 3 of 3). Stop trying to fix it. Finish now and tell the user the checks fail: name the check and paste the output below. Your next stop won't be blocked.$until_change" >&2
fi
echo "$out" | tail -n 60 >&2
exit 2
