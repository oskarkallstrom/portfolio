#!/bin/bash
# SessionStart hook. In a Claude Code cloud session it installs this repo's packages,
# so lint, type check and tests can run. It skips the install when nothing has changed.
if [ "$CLAUDE_CODE_REMOTE" != "true" ]; then exit 0; fi
cd "$CLAUDE_PROJECT_DIR" || exit 0
stamp=node_modules/.install-stamp
if ! sha256sum --check --status "$stamp" 2>/dev/null; then
  rm -f "$stamp"
  if out=$(npm ci --ignore-scripts --no-audit --no-fund 2>&1); then
    sha256sum package.json package-lock.json .claude/hooks/session-start.sh > "$stamp"
  else
    echo "Package install failed, so lint, type check and tests can't run in this session. Tell the user what npm's lines below say. Only if they show registry.npmjs.org refused or unreachable does the cloud environment's network access need to allow it."
    # npm prints the cause first and its usage text last, so show its first 15 error lines.
    echo "$out" | grep -m 15 '^npm error' || echo "$out" | tail -n 15
  fi
fi
exit 0
