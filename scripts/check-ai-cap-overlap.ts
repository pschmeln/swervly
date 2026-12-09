/**
 * Proves on real Postgres that two AI-cap reservations at the limit, running at the same time,
 * can't both pass (P1, decision B). Run ONLY against a temporary Neon branch named agent-0015,
 * copied from production with migration 0015 applied, then delete the branch.
 *
 *   AGENT_0015_DATABASE_URL=... npx tsx scripts/check-ai-cap-overlap.ts
 *   npx tsx scripts/check-ai-cap-overlap.ts --print-sql      print the SQL; no database needed
 *
 * It sends exactly the statements src/lib/ai/reserve-sql.ts builds for the app. Each round seeds a
 * fake user (example.invalid) with 4 of 5 weekly project_gen calls, then runs two transactions at
 * once over Neon HTTP, the same driver the app uses. Each transaction holds its row for 2 seconds
 * before committing, so the two overlap.
 *   - Control rounds (no lock): both inserts should succeed. That proves the transactions really
 *     overlapped. If no control round races, the result is INCONCLUSIVE (exit 2).
 *   - Lock rounds (the app's batch): exactly one insert per round. Any round with two is a FAIL
 *     (exit 1).
 * The fake users and their rows are deleted at the end (cascade), pass or fail. The connection
 * string is read from AGENT_0015_DATABASE_URL only and never printed.
 */
import { neon } from "@neondatabase/serverless";
import { PgDialect } from "drizzle-orm/pg-core";
import { reservationStatements } from "../src/lib/ai/reserve-sql";

const ROUNDS = 5;
const HOLD_SECONDS = 2;
const FEATURE = "project_gen";
const fakeUserId = (round: number) => `aaaaaaaa-0015-4000-8000-${String(round).padStart(12, "0")}`;

const dialect = new PgDialect();

/** A refusal written by this script. Its message never contains the connection string. */
class Refusal extends Error {}

function appStatements(userId: string) {
  const s = reservationStatements(userId, FEATURE, undefined);
  return { lock: dialect.sqlToQuery(s.lock), insert: dialect.sqlToQuery(s.insert) };
}

function printSql(): void {
  const { lock, insert } = appStatements(fakeUserId(1));
  console.log("-- Seed (per round)");
  console.log(`insert into users (id, clerk_id, email) values ('${fakeUserId(1)}', 'agent-0015-fake-1', 'agent-0015-fake-1@example.invalid');`);
  console.log(`insert into ai_usage (user_id, feature, model) select '${fakeUserId(1)}', '${FEATURE}', 'seed' from generate_series(1, 4);`);
  console.log("\n-- Each of the two simultaneous transactions (lock rounds)");
  console.log("select clock_timestamp() as started;");
  console.log(`${lock.sql};  -- params: ${JSON.stringify(lock.params)}`);
  console.log(`${insert.sql.replace(/\s+/g, " ")};  -- params: ${JSON.stringify(insert.params)}`);
  console.log(`select pg_sleep(${HOLD_SECONDS}), clock_timestamp() as finished;`);
  console.log("\n-- Control rounds: the same transaction without the lock statement");
  console.log("\n-- Cleanup");
  console.log(`delete from users where id::text like 'aaaaaaaa-0015-4000-8000-%';`);
}

async function main(): Promise<void> {
  if (process.argv.includes("--print-sql")) return printSql();

  const url = process.env.AGENT_0015_DATABASE_URL;
  if (!url) throw new Refusal("Set AGENT_0015_DATABASE_URL to the agent-0015 branch (never production).");
  if (url === process.env.DATABASE_URL) throw new Refusal("AGENT_0015_DATABASE_URL equals DATABASE_URL; refusing.");
  const sql = neon(url);

  const [check] = await sql`select to_regclass('public.ai_usage') is not null as has_ai_usage`;
  if (!check?.has_ai_usage) throw new Refusal("ai_usage is missing: apply 0015 to agent-0015 first.");

  async function seed(round: number): Promise<void> {
    const id = fakeUserId(round);
    await sql.transaction([
      sql`delete from users where id = ${id}::uuid`,
      sql`insert into users (id, clerk_id, email) values (${id}::uuid, ${`agent-0015-fake-${round}`}, ${`agent-0015-fake-${round}@example.invalid`})`,
      sql`insert into ai_usage (user_id, feature, model) select ${id}::uuid, ${FEATURE}, 'seed' from generate_series(1, 4)`,
    ]);
  }

  async function attempt(userId: string, withLock: boolean) {
    const { lock, insert } = appStatements(userId);
    const results = await sql.transaction((txn) => [
      txn`select clock_timestamp() as started`,
      ...(withLock ? [txn.query(lock.sql, lock.params)] : []),
      txn.query(insert.sql, insert.params),
      txn`select pg_sleep(${HOLD_SECONDS}), clock_timestamp() as finished`,
    ]);
    const started = new Date((results[0] as { started: string }[])[0].started).getTime();
    const inserted = (results[withLock ? 2 : 1] as unknown[]).length;
    const finished = new Date((results.at(-1) as { finished: string }[])[0].finished).getTime();
    return { started, finished, inserted };
  }

  async function round(n: number, withLock: boolean) {
    await seed(n);
    const [a, b] = await Promise.all([attempt(fakeUserId(n), withLock), attempt(fakeUserId(n), withLock)]);
    const startGapMs = Math.abs(a.started - b.started);
    const overlapped = Math.max(a.started, b.started) < Math.min(a.finished, b.finished);
    const [{ count }] = (await sql`select count(*)::int as count from ai_usage where user_id = ${fakeUserId(n)}::uuid and feature = ${FEATURE}`) as { count: number }[];
    return { inserted: a.inserted + b.inserted, rowsAfter: count, startGapMs, overlapped };
  }

  let failed = false;
  let controlRaced = false;
  try {
    for (let n = 1; n <= ROUNDS; n++) {
      const r = await round(n, false);
      if (r.inserted === 2) controlRaced = true;
      console.log(`control ${n}: inserts=${r.inserted} rows=${r.rowsAfter} startGap=${r.startGapMs}ms overlapped=${r.overlapped}`);
    }
    for (let n = 1; n <= ROUNDS; n++) {
      const r = await round(ROUNDS + n, true);
      if (r.inserted !== 1 || r.rowsAfter !== 5) failed = true;
      console.log(`lock    ${n}: inserts=${r.inserted} rows=${r.rowsAfter} startGap=${r.startGapMs}ms overlapped=${r.overlapped}`);
    }
  } finally {
    await sql`delete from users where id::text like 'aaaaaaaa-0015-4000-8000-%'`;
    const [left] = (await sql`select count(*)::int as n from users where id::text like 'aaaaaaaa-0015-4000-8000-%'`) as { n: number }[];
    console.log(`cleanup: fake users left=${left.n}`);
  }

  if (failed) {
    console.log("FAIL: a lock round let two reservations through.");
    process.exit(1);
  }
  if (!controlRaced) {
    console.log("INCONCLUSIVE: no control round raced, so the transactions may not have overlapped.");
    process.exit(2);
  }
  console.log("PASS: without the lock two calls passed the cap; with it, exactly one did, every round.");
}

main().catch((error: unknown) => {
  // Database errors are shown by name only, so nothing from the connection can be printed.
  console.error("check-ai-cap-overlap failed:", error instanceof Refusal ? error.message : error instanceof Error ? error.name : typeof error);
  process.exit(1);
});
