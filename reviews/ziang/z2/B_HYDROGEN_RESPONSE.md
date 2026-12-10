# B — Hydrogen 逐项回复（待新 SHA 复审）

原 B=28135a5a8a096fe8ba401036f489e6d930e9dd9e，结论 CONDITIONAL PASS。

- B-1：核对实际安装 ORM 0.45.4/kit 0.31.11；区分 HTTP 无整体事务与 kit WebSocket 有事务但缺历史/超时/锁保护。新增离线准备器，输出可供 psql 执行的严格单事务 SQL，不连接任何数据库。真实环境 0015 历史仍待 Peter；没有伪造核验记录。
- B-1/B-3：BEGIN 内先设置 lock_timeout=2s、statement_timeout=60s，再拿共享 advisory lock 和 ledger 表锁。检查实际 ledger 列、serial PK、完整历史、0015 hash、前后 metadata fingerprint；DDL 与 ledger 同一事务。所有迁移执行器必须协调使用同一锁。目标 Neon endpoint 必须由人工另核。
- B-1/B-4：新增仅本地容器测试：成功及重放、ledger 插入后故意失败回滚、错误历史/部分 schema、已应用但 schema/hash 漂移、未知 ledger 结构、并发锁超时；与旧 7 项约束测试分开记录。Neon 仍未授权且未运行。
- B-2：C 新增独立 SQL/ORM PG metadata 对照测试与证据，比较列、默认值、PK/FK/CHECK/UNIQUE/index；不运行 drizzle-kit、不伪造 migration snapshot、不在 B 重复引入 ORM 运行时。
- B-5：保留 exit 3；共享环境迁移、发布与执行顺序仍需单独批准。
