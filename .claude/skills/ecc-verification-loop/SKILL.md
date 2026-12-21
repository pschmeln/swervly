---
name: "ecc-verification-loop"
description: "After scripts/preflight.sh passes, gather the evidence preflight cannot check: behavior a user would see, screens at 375px and desktop, and what could not be checked. Use before asking to push."
---

# Verification and evidence

Adapted from the `verification-loop` skill in ECC (github.com/affaan-m/ECC, commit 4adeee6). Copyright (c) 2026 Affaan Mustafa, MIT License. Rewritten for Swervly so it does not repeat `scripts/preflight.sh`.

## Before asking to push

1. Run `scripts/preflight.sh`. It checks the branch, change size, sensitive files, edited migrations, secrets, stray `.env` files, debug logging, missing tests and lockfile drift, then runs `npx next typegen && npm run check` (tsc, eslint, vitest, next build), the same steps as CI. If it exits with `1`, fix the FAIL lines and run it again. Do not continue past a failing preflight.
2. Do the evidence steps in `docs/AGENT_SAFETY.md` section 4.3 that match your change. Read `git diff origin/main...HEAD` with the questions in section 4.2. For security-sensitive changes, use `.claude/skills/ecc-security-review/SKILL.md`.
3. Report in the permission request and the pull request using `.github/pull_request_template.md` (the "How I checked" section). Don't claim what you didn't check. "Tests pass" means you ran them and saw them pass.

There is no `npm test` script and no coverage setup. Run one test file with `npx vitest run <file>`. Never run `npm install`; ask the human.

## After the push (once it is approved)

Follow `docs/AGENT_SAFETY.md` section 4.4.
