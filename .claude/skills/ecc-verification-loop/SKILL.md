---
name: "ecc-verification-loop"
description: "After scripts/preflight.sh passes, gather the evidence preflight cannot check: behavior a user would see, screens at 375px and desktop, and what could not be checked. Use before asking to push."
---

# Verification and evidence

Adapted from the `verification-loop` skill in ECC (github.com/affaan-m/ECC, commit 4adeee6). Copyright (c) 2026 Affaan Mustafa, MIT License. Rewritten for Swervly so it does not repeat `scripts/preflight.sh`.

## Order

1. Run `scripts/preflight.sh`. It checks the branch, change size, sensitive files, edited migrations, secrets, stray `.env` files, debug logging, missing tests and lockfile drift, then runs `npx next typegen && npm run check` (tsc, eslint, vitest, next build), the same steps as CI. If it exits with `1`, fix the FAIL lines and run it again. Do not continue past a failing preflight.
2. Do the evidence steps below that match your change.
3. Report using the format below, in the permission request and the pull request ("How I checked").

There is no `npm test` script and no coverage setup. Run one test file with `npx vitest run <file>`. Never run `npm install`; ask the human.

## Evidence preflight cannot check

Preflight proves the code type-checks, lints, passes its tests and builds. It does not prove the change does what the task asked. Check that yourself:

- **Bug fixes:** show the regression test failing before the fix and passing after it. Say which test.
- **Routes that read or change a user's rows:** a cross-user test where user B gets 404 and changes nothing on user A's rows (see `tests/review/cross-user-authorization.test.ts`, which uses `tests/review/memory-db.ts`).
- **Screens:** run `npm run dev` and open the changed page at 375px wide and at desktop width. Check keyboard focus, and the loading, empty and error states. Keep a screenshot or a short description of what you saw.
- **Schema or data changes:** test the migration on a temporary Neon branch `agent-<topic>` copied from production, as `docs/AGENT_SAFETY.md` section 4.3 describes, and put the results in the pull request.
- **Your own diff:** read `git diff origin/main...HEAD` line by line with the questions in `docs/AGENT_SAFETY.md` section 4.2.
- **Security-sensitive changes:** use `.claude/skills/ecc-security-review/SKILL.md`.

## After the push (once it is approved)

Wait for **Check / check** and the Vercel preview. Open the preview and repeat the screen check there. Look at Sentry for new errors from the preview environment. CI's build is the one that counts if a local `next build` failed only on `next/font`.

## Report format

```
VERIFICATION REPORT
===================
scripts/preflight.sh: [exit 0 / exit 3 / exit 1] <ASK or FAIL lines, if any>
Tests added/changed:  <files, and failing-then-passing result for bug fixes>
Cross-user test:      [PASS/FAIL/NOT APPLICABLE]
Screens:              [375px: ... / desktop: ... / NOT APPLICABLE]
Migration on Neon copy: [results / NOT APPLICABLE]
Couldn't check:       <anything, or "nothing">

Overall: [READY / NOT READY] to ask to push
After push: CI [..], Vercel preview [..], or NOT YET PUSHED
```

Don't claim what you didn't check. "Tests pass" means you ran them and saw them pass.
