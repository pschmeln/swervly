# Z2 B — Atomic migration execution and deployment contract (not executed)

Candidate B depends on A only as a review stack; the SQL has no catalog-data dependency. Keep all of 0016 and its journal entry together. Runtime/ORM follows in C. No source data seeding belongs in B.

## Evidence and unknowns
Repository docs/RUNBOOK.md, Keeping the test databases in step, defines drizzle.__drizzle_migrations(hash, created_at), file SHA-256 and journal when. 0015 when=1796300000000; 0016 when=1796300001000. 0015 SQL and journal are unchanged. Configuration uses PostgreSQL drizzle-kit 0.31.11; runtime uses drizzle-orm 0.45.4 neon-http. Installed neon-http/migrator.js executes statements and subsequent ledger inserts separately, not one transaction. Do NOT use this runtime migrator for 0016. The runbook assertion about npm run db:migrate is not a verification of every adapter/version.

No Neon connection or query was made. Actual per-environment 0015 ledger hashes, history shape, DDL completeness and the runner Peter actually used remain UNVERIFIED. A local synthetic ledger validates mechanics only. Peter must confirm those facts before any database execution.

## Proposed human-run direct PostgreSQL transaction
Bind approved commit + raw SQL SHA-256 + target project/branch/endpoint/database. Read the journal and raw file bytes; compute SHA-256 without newline conversion. Establish ONE non-pooled PostgreSQL session using a reviewed runner (for example psql with ON_ERROR_STOP and a generated, reviewed SQL file); never print credentials. Do not run drizzle-kit generate/migrate/push or the Neon HTTP migrator as a shortcut.

Before DDL: verify server PG18, real ledger schema, exact 0015 hash and timestamp, ordered complete history through 0015, expected columns/constraints, and absence of all 0016 objects. Table existence alone is insufficient. Do not create a replacement ledger on a database whose history is unknown.

BEGIN; SET LOCAL lock_timeout='2s'; SET LOCAL statement_timeout='60s'; acquire a reviewed transaction-scoped advisory lock shared by ALL migration runners. Re-read ledger after locking. Execute all 0016 statements (split only on the literal statement-breakpoint delimiter, not semicolons inside DO blocks). Insert exactly one ledger row with the RAW file hash and created_at=1796300001000. Verify schema and ledger before COMMIT in the same session. These are instructions for a separately authorized runner, not executable automation or permission to run now.

On any error: stop, ROLLBACK and close the session. Transactional DDL and ledger insertion roll back together. A disconnect before COMMIT rolls back; a lost COMMIT acknowledgement is ambiguous: reconnect read-only and compare BOTH exact ledger/hash and expected schema. Never blindly retry.

Retry only if 0016 ledger/object absence and intact 0015 are proven. Matching 0016 ledger AND complete expected schema means already applied: no-op after verification. Different hash/timestamp, partial objects, missing ledger with objects, or ledger with missing objects means STOP for Peter; no DROP, no editing applied SQL, no stamping over drift. Repair requires an independently approved forward migration/recovery plan.

## Locks and environments
Regular CREATE INDEX and ALTER TABLE can block writers and retain locks until transaction end. 2s is a lock-wait limit, not a transaction duration limit; 60s is per-statement. Measure on an approved isolated Neon copy; do not raise limits after timeout. If unsafe, propose a separately approved staged/concurrent-index design rather than silently splitting this migration.

Order: approved temporary Neon validation -> human-approved dev-peter -> dev-li -> production -> C application deployment/merge according to Peter's release controls. Recheck 0015 and ledger on EACH target; do not infer from another environment. A/B may be reviewed separately; no C runtime deployment against pre-0016 DB, even with flags off. Apply no migration as part of local review preparation.

Rollback: failed transaction rolls back; after commit revert application code while retaining additive schema/data. No DROP of student data, no rewrite of applied 0016. Further correction is forward-only.

## Independent review
Verify exact hashes, 0015 proof, failed transaction including ledger, ambiguous commit recovery, timeout behavior, old rows/constraints/cascades and environment order. Local tests do not replace Neon acceptance; no independent PASS is claimed.


## Hydrogen 修复：可执行方案与实际版本
已检查锁文件和安装源码：drizzle-orm 0.45.4 / drizzle-kit 0.31.11。neon-http migrator 无整体事务，禁止使用。drizzle-kit 当前仅安装 Neon driver 时走 WebSocket Pool + neon-serverless/migrator，虽有 session.transaction，但不校验完整历史 hash、无超时/迁移锁；也不能直接替代本方案。

scripts/prepare-z2-migration.ts 是离线准备器，不读取连接串、不连接数据库、不执行 SQL。输入必须含人工确认的 target label/database、完整 0000–0015 历史和迁移前后 metadata SHA-256；输出必须为新文件。scripts/lib/z2-migration-plan.ts 生成一个 psql 单事务计划，固定 reviewed LF SQL hash、when，检查 PG18/数据库、实际 ledger 三列与 serial PK、全历史与 schema；先设 2s lock_timeout / 60s statement_timeout，取得所有迁移共享 advisory lock 及 ledger 表锁，再运行完整 SQL 与 ledger insert，验证后 COMMIT。

相同 ledger+完整 post-schema 的重试为 no-op；错误 hash、部分 schema、未来/重复 ledger、ledger/schema 不一致全部停止。中途错误由 ON_ERROR_STOP 关闭连接回滚；COMMIT 回执丢失时先只读比对同一 ledger/schema，不盲重试。其他 runner 必须停用或使用同一锁，不能声称 advisory lock 会约束不合作的执行器。目标 label 不能在 PostgreSQL 内证明 Neon branch identity，人工必须另行核对获批 branch/endpoint/direct URL。

真实各环境 ledger 仍未知；没有创建替代记录或伪造 Peter 确认。实际 ledger 若不是安装代码所声明结构则拒绝，需 Peter 另审方案。尚无可执行 Neon 计划，因为缺少获批证据。B 的本地 runner 测试与 C 的独立 SQL/ORM metadata 对照证据随新包提供；它们不是 Neon 验收。生产顺序与原门槛不变。
