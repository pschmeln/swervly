// `npm run db:migrate` is blocked while migration 0016 is pending (#103).
// drizzle-kit migrate would apply 0016 outside the reviewed single-transaction,
// hash-checked process, which can leave a shared Neon branch half-migrated.
// Apply 0016 only as described in reviews/ziang/z2/MIGRATION_EXECUTION_CONTRACT.md.
// Remove this guard (restore "db:migrate": "drizzle-kit migrate") only after both
// founders agree, once 0016 is applied on dev-peter, dev-li and production.
console.error(
  [
    "",
    "npm run db:migrate is blocked.",
    "Migration 0016 must be applied with the reviewed runner, one branch at a time:",
    "  reviews/ziang/z2/MIGRATION_EXECUTION_CONTRACT.md",
    "Do not use drizzle-kit migrate or push against dev-peter, dev-li or production.",
    "",
  ].join("\n"),
);
process.exit(1);
