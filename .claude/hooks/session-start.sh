#!/bin/bash
# SessionStart hook. In a Claude Code cloud session it installs this repo's packages,
# so lint, type check and tests can run. It skips the install when nothing has changed.
if [ "$CLAUDE_CODE_REMOTE" != "true" ]; then exit 0; fi
cd "$CLAUDE_PROJECT_DIR" || exit 0
stamp=node_modules/.install-stamp
if ! sha256sum --check --status "$stamp" 2>/dev/null; then
  rm -f "$stamp"
  if npm ci --ignore-scripts --no-audit --no-fund >/dev/null 2>&1; then
    sha256sum package.json package-lock.json .claude/hooks/session-start.sh > "$stamp"
  else
    echo "Package install failed, so lint, type check and tests can't run in this session. Tell the user. The cloud environment's network access has to allow registry.npmjs.org."
  fi
fi
exit 0
