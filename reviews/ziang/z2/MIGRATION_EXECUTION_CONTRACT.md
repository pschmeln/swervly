# Z2 B — Atomic migration contract (post-#102 documentation reconciliation)

This document describes the already reviewed implementation at B 4079181991af3dc8fb9c4a86f0c2398bafb44d4e. This reconciliation changes documentation only, not migration SQL, journal, runner behavior or Peter's contract. All execution remains separately authorized.

## Scope and verified version evidence

Keep the complete 0016 SQL and journal entry atomic. B contains migration files, offline tooling and tests; runtime/ORM follows in C. There is no automatic migration or Seed in B. Installed reviewed versions are drizzle-orm 0.45.4 and drizzle-kit 0.31.11. neon-http/migrator executes statements and ledger insertion separately and must not execute 0016. A generic kit/ORM transaction wrapper does not replace the reviewed target, ledger, hash, fingerprint and timeout checks.

0015 when=1796300000000; 0016 when=1796300001000. Exact approved original LF SQL SHA-256:
`1f0197dcf3bac37a384afe2dfd7e2b190a75470f1c3691940c68f000ca2cb73a`.
No byte normalization is permitted as a substitute for strict 0016 validation. Use a verified LF checkout/resource; CRLF input must fail closed. Do not edit applied SQL or historical ledger records.

## Peter's final ledger and coordination rules

Peter's read-only baseline confirmation was relayed by the user: dev-peter, dev-li and production each had 16 ledger rows through 0015; latest id=16, created_at=1796300000000, hash=`fd17e13a7ab9f0f164423035c489c90109f18ac685f89619e911fa441ad98b22`. Historical 0014 hash differed from the repository file. These are supplied confirmations, not fresh SQL observations in this local preparation. Recheck the actual target immediately before any separately authorized execution.

- Validate every 0000–0015 created_at and its order. Actual SQL reads history ORDER BY id; the runner also verifies the ledger's exact columns, serial identity and primary key.
- Strictly compare hash only for latest 0015 against the fixed value above. Older hashes may be retained as evidence but are not compared or rewritten. A historical 0014 hash mismatch alone is not a rejection.
- Strictly validate the exact original 0016 LF SQL hash above.
- Commit all 0016 DDL and exactly one ledger INSERT together in one transaction. Validate before/after schema fingerprints in that same transaction.
- Shared execution uses explicit `mode: "peter-verified-neon"` with `coordination: "owner-serialized"`. Only the migration owner executes, one branch at a time. No additional mandatory advisory or explicit ledger table lock is introduced. Ordinary PostgreSQL DDL/transaction locks still apply.
- The code retains a separate advisory-locked mode/default for synthetic-local testing. It is not the shared-database agreement; shared mode rejects a missing owner-serialized acknowledgement. This pre-existing behavior is unchanged.

## Offline preparer and single-session execution boundary

`scripts/prepare-z2-migration.ts` reads verified evidence and repository files and writes a NEW plan file (`flag: wx`). It reads no connection string, connects to no database, and executes no SQL. Evidence binds target label/database, ordered history and before/after metadata fingerprints. Target labels and current_database() cannot prove a Neon branch identity: separately verify project, branch, endpoint, host and direct connection before connecting, and never log credentials.

Only after separate authorization, use one non-pooled PostgreSQL session with a reviewed client (for example psql -X -v ON_ERROR_STOP=1). Do not use drizzle-kit generate/migrate/push or the HTTP migrator as a shortcut. Do not invent or replace an unknown ledger.

Generated shared plan sequence:
1. BEGIN; SET LOCAL lock_timeout='2s'; SET LOCAL statement_timeout='60s'; SET LOCAL search_path=public,pg_catalog.
2. Verify target database/PG18, actual ledger shape and identity, ordered complete timestamps, latest 0015 hash and expected schema fingerprint. Require the exact expected baseline, with no partial 0016 state.
3. Execute the original 0016 statements (split only on the statement-breakpoint delimiter, never ordinary semicolons inside DO blocks).
4. Insert ledger hash=approved 0016 LF SHA-256 and created_at=1796300001000; verify after-schema fingerprint; COMMIT all changes together.

## Failure, retry and recovery

Any error stops execution. ROLLBACK and close the session; ON_ERROR_STOP must terminate an errored script, rolling back its open transaction. Disconnect before COMMIT rolls back. Lost COMMIT acknowledgement is ambiguous: reconnect read-only to the same independently verified target and compare BOTH exact ledger/hash and expected schema. Never automatically retry.

A complete matching applied ledger plus complete expected after-schema is a verified no-op. Unexpected or reordered/missing/duplicate timestamps, incorrect 0015/0016 hash, future history, partial objects, missing ledger with objects, or ledger with wrong/missing schema must STOP. No DROP, history edits, blind stamping or automatic repair. Any recovery requires a separately approved plan.

## Locks, environment order and rollback

Regular CREATE INDEX and ALTER TABLE can block writers and retain ordinary locks until transaction end. lock_timeout=2s limits lock waiting; statement_timeout=60s is per statement, not a total transaction deadline. Measure on a separately approved isolated copy; do not increase timeouts after failure or split 0016 without Peter's agreement.

Sequence: separately authorized isolated Neon validation -> dev-peter -> dev-li -> production -> C release under Peter's controls. Notify Peter BEFORE production. Recheck each target independently. Local synthetic PG18 tests do not verify any shared environment. Do not deploy C against a pre-0016 database, even with feature flags off.

After a failed transaction, confirm rollback read-only. After a successful commit, rollback application code if needed while retaining additive schema/student data; do not DROP student data or rewrite applied 0016. Correction is forward-only after coordination. 0017_coop_feedback_release (when=1796300002000) and all later migrations remain reserved for Peter; do not generate, rename or edit them autonomously.

## Review status

Original Hydrogen R1/R2 and GPT-6 R3 conclusions remain tied to their original SHAs. Post-#102 candidate requires refreshed verification and review mapping. SQL/ORM equivalence evidence belongs to C; B must not import C runtime/schema simply to repeat it. This document does not authorize push, PR changes, Neon, shared migrations, Seed or deployment.
