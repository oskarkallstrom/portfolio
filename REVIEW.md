# Review rules

These rules are for code review only. CLAUDE.md holds the rules for writing code, and its Secrets and Architecture sections apply to every review.

## What counts as Important
- A bug that changes what a user sees or gets, loses data, or breaks an acceptance criterion in SPEC.md.
- Anything that breaks a Secrets or Architecture rule in CLAUDE.md.
- A test, eval threshold or labelled answer that was weakened, skipped or deleted without a row in the decision log.

## Always check
- New environment variables: each one is in .env.example with an empty value and in the README's "Secrets and settings" list by name, with what it is for and where it is set. Secret values live only in the platform's secret store, never in the README, code, the repo, a prompt or the chat, so no value appears anywhere in the diff.
- Changes to .github/workflows/, .claude/ and the list of dependencies.

## Do not report
- Formatting, import order and unused imports: the linter and the formatter enforce them in CI.
- Type errors: the type check in CI enforces them.
- Preferences about naming or structure that don't change behavior.
- More than three minor notes. Pick the three that matter most and leave the rest out.

## How to write a finding
- One finding per problem: the file and line, what goes wrong and for whom, and the smallest fix.
- Plain language. The reader is a product manager.
