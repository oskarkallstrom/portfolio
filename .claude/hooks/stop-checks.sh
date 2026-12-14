#!/bin/bash
# Stop hook. Each time Claude tries to finish, it runs the fast checks. If one fails,
# exit code 2 sends the output back to Claude, which fixes the cause and tries again.
# After three blocks in a row it lets Claude stop and report the failure. A pass resets the count,
# and so does the first stop of a new turn.
# Only fast, free checks belong here. Slow tests, browser tests and evals stay in CI.
input=$(cat)
cd "$CLAUDE_PROJECT_DIR" || exit 0
[ -d node_modules ] || exit 0
# Skip the checks when nothing has changed since they last passed.
state=$( { git rev-parse HEAD; git diff HEAD; git ls-files --others --exclude-standard -z | xargs -0 git hash-object; } 2>/dev/null | git hash-object --stdin )
stamp=node_modules/.stop-checks-ok
blocks_file=node_modules/.stop-checks-blocks
if [ -n "$state" ] && [ "$(cat "$stamp" 2>/dev/null)" = "$state" ]; then
  rm -f "$blocks_file"
  exit 0
fi
run_checks() {
  npm run --silent lint || return 1
  npm run --silent typecheck || return 1
}
if out=$(run_checks 2>&1); then
  echo "$state" > "$stamp"
  rm -f "$blocks_file"
  exit 0
fi
# stop_hook_active is false on the first stop of a turn, so a count left by an interrupted turn starts over.
# Only an explicit false resets it: if the field is missing, the count still ends the loop.
echo "$input" | grep -Eq '"stop_hook_active" *: *false' && rm -f "$blocks_file"
blocks=$(cat "$blocks_file" 2>/dev/null)
case $blocks in '' | *[!0-9]*) blocks=0 ;; esac
if [ "$blocks" -ge 3 ]; then
  # Three blocks in a row: let Claude stop. The third block told it to report the failure.
  rm -f "$blocks_file"
  echo '{"systemMessage": "The fast checks still fail after three tries, so Claude was allowed to stop. Its last reply should say which check fails."}'
  exit 0
fi
blocks=$((blocks + 1))
echo "$blocks" > "$blocks_file"
if [ "$blocks" -lt 3 ]; then
  echo "The fast checks failed (block $blocks of 3). Fix the cause, not the check, then finish." >&2
else
  echo "The fast checks failed again (block 3 of 3). Stop trying to fix it. Finish now and tell the user the checks fail: name the check and paste the output below. Your next stop won't be blocked." >&2
fi
echo "$out" | tail -n 60 >&2
exit 2
