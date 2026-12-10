import { AsyncLocalStorage } from "node:async_hooks";

/**
 * A stand-in for Postgres that understands only the ai_usage statements src/lib/ai sends. It
 * models the two things the cap relies on:
 *   - pg_advisory_xact_lock blocks other batches with the same key until the batch ends;
 *   - the conditional insert reads the count, yields, then writes, so two batches that don't hold
 *     the lock really do race (both read the old count).
 * Use with vi.mock("@/db", () => fakeDbModule(state)).
 */

export type UsageRow = {
  id: string;
  user_id: string;
  feature: string;
  scope_id: string | null;
  model: string | null;
  tokens_in: number | null;
  tokens_out: number | null;
  created_at: number;
};

export type FakeState = {
  rows: UsageRow[];
  now: number;
  statements: { sql: string; params: unknown[] }[];
  batches: string[][];
};

export function newFakeState(): FakeState {
  return { rows: [], now: Date.parse("2026-12-09T12:00:00Z"), statements: [], batches: [] };
}

const locks = new Map<string, Promise<void>>();
const tx = new AsyncLocalStorage<{ releases: (() => void)[]; sqls: string[] }>();
let nextId = 1;

async function takeLock(key: string): Promise<() => void> {
  while (locks.has(key)) await locks.get(key);
  let release!: () => void;
  locks.set(key, new Promise<void>((resolve) => (release = resolve)));
  return () => {
    locks.delete(key);
    release();
  };
}

const tick = () => new Promise((resolve) => setTimeout(resolve, 5));

/** Param value for a "$n" placeholder captured by a regex (1-based, as Postgres numbers them). */
function param(params: unknown[], match: RegExpMatchArray | null): unknown {
  return match ? params[Number(match[1]) - 1] : undefined;
}

/**
 * The rows one count/retry subquery's WHERE selects. Each subquery carries its own "$n"
 * placeholders, so a statement with two filters (cap and backstop) is read correctly.
 */
function rowsFor(state: FakeState, segment: string, params: unknown[]) {
  const userId = param(params, segment.match(/user_id = \$(\d+)/));
  const feature = param(params, segment.match(/feature = \$(\d+)/));
  const scopeMatch = segment.match(/scope_id = \$(\d+)/);
  const scopeId = param(params, scopeMatch);
  const windowMatch = segment.match(/created_at > now\(\) - make_interval\(secs => \$(\d+)\)/);
  const windowSeconds = windowMatch ? Number(param(params, windowMatch)) : null;
  return state.rows.filter(
    (row) =>
      row.user_id === userId &&
      row.feature === feature &&
      (!scopeMatch || row.scope_id === scopeId) &&
      (windowSeconds === null || row.created_at > state.now - windowSeconds * 1000),
  );
}

/** The "(select ...)" subqueries of a statement, outermost only. */
function subqueries(text: string): string[] {
  const out: string[] = [];
  let depth = 0;
  let start = -1;
  for (let i = 0; i < text.length; i++) {
    if (text.startsWith("(select ", i)) {
      if (depth === 0) start = i;
      depth++;
      i += "(select".length - 1;
    } else if (text[i] === "(" ) {
      if (depth > 0) depth++;
    } else if (text[i] === ")" && depth > 0) {
      depth--;
      if (depth === 0) out.push(text.slice(start, i + 1));
    }
  }
  return out;
}

function retryFrom(state: FakeState, segment: string, params: unknown[]): string | null {
  const windowSeconds = Number(param(params, segment.match(/created_at \+ make_interval\(secs => \$(\d+)\)/)));
  const offset = Number(param(params, segment.match(/offset \$(\d+)/)));
  const sorted = rowsFor(state, segment, params).sort((x, y) => y.created_at - x.created_at);
  const row = sorted[offset];
  return row ? new Date(row.created_at + windowSeconds * 1000).toISOString() : null;
}

export async function runStatement(state: FakeState, sql: string, params: unknown[]): Promise<unknown[]> {
  const text = sql.replace(/\s+/g, " ").trim();
  state.statements.push({ sql: text, params });
  tx.getStore()?.sqls.push(text);

  if (text.includes("pg_advisory_xact_lock")) {
    const release = await takeLock(String(params[0]));
    const store = tx.getStore();
    if (store) store.releases.push(release);
    else release(); // outside a batch the lock ends with the statement
    return [{}];
  }
  if (text.startsWith("insert into ai_usage")) {
    const [userId, feature, scopeId] = params as [string, string, string | null];
    // Each "(select count(*) ...) < $n" must hold: the cap, and the backstop if there is one.
    const checks = subqueries(text).map((segment) => {
      const after = text.slice(text.indexOf(segment) + segment.length);
      const limit = Number(param(params, after.match(/^ < \$(\d+)/)));
      return { count: rowsFor(state, segment, params).length, limit };
    });
    await tick(); // another batch may run here; only the advisory lock keeps it out
    if (checks.length === 0 || checks.some((c) => c.count >= c.limit)) return [];
    const id = `00000000-0000-4000-8000-${String(nextId++).padStart(12, "0")}`;
    state.rows.push({ id, user_id: userId, feature, scope_id: scopeId, model: null, tokens_in: null, tokens_out: null, created_at: state.now });
    return [{ id }];
  }
  if (text.startsWith("select (select count(*)::int")) {
    // The state row: main_count, main_retry_at, backstop_count, backstop_retry_at.
    const parts = subqueries(text);
    const counts = parts.filter((p) => p.startsWith("(select count(*)"));
    const retries = parts.filter((p) => p.startsWith("(select created_at + make_interval"));
    const hasBackstop = counts.length === 2;
    const mainWindowed = text.includes("as main_retry_at") && !/null::timestamptz as main_retry_at/.test(text);
    const mainRetry = mainWindowed ? retries[0] : undefined;
    const backstopRetry = hasBackstop ? retries[mainWindowed ? 1 : 0] : undefined;
    return [
      {
        main_count: rowsFor(state, counts[0], params).length,
        main_retry_at: mainRetry ? retryFrom(state, mainRetry, params) : null,
        backstop_count: hasBackstop ? rowsFor(state, counts[1], params).length : 0,
        backstop_retry_at: backstopRetry ? retryFrom(state, backstopRetry, params) : null,
      },
    ];
  }
  if (text.startsWith('update "ai_usage"')) {
    const [model, tokensIn, tokensOut, id, userId] = params as [string, number | null, number | null, string, string];
    for (const row of state.rows) {
      if (row.id === id && row.user_id === userId) Object.assign(row, { model, tokens_in: tokensIn, tokens_out: tokensOut });
    }
    return [];
  }
  if (text.startsWith('delete from "ai_usage"')) {
    const [id, userId] = params as [string, string];
    const onlyUnanswered = /"model" is null/.test(text); // follow the SQL, so dropping the guard shows up
    state.rows = state.rows.filter((row) => !(row.id === id && row.user_id === userId && (!onlyUnanswered || row.model === null)));
    return [];
  }
  return [];
}

/** The module to return from vi.mock("@/db"). */
export async function fakeDbModule(state: FakeState) {
  const { drizzle } = await import("drizzle-orm/pg-proxy");
  const db = drizzle(async (sql, params) => ({ rows: await runStatement(state, sql, params) }));
  const batch = async (queries: readonly PromiseLike<unknown>[]) => {
    const store = { releases: [] as (() => void)[], sqls: [] as string[] };
    try {
      return await tx.run(store, async () => {
        const out: unknown[] = [];
        for (const query of queries) out.push(await query);
        return out;
      });
    } finally {
      state.batches.push(store.sqls);
      for (const release of store.releases) release(); // locks end at commit
    }
  };
  return { db: Object.assign(db, { batch }) };
}

/** One shared state per test file (vi.mock factories can't see the test's own variables). */
export const fakeState: FakeState = newFakeState();

export function resetFakeState(): void {
  Object.assign(fakeState, newFakeState());
}
