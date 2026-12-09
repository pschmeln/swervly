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

function matching(state: FakeState, sql: string, params: unknown[], from: number) {
  // Filter params follow the order in capFilter: user, feature, [scope], [window seconds].
  let i = from;
  const userId = params[i++];
  const feature = params[i++];
  const perScope = /scope_id = \$\d+/.test(sql);
  const scopeId = perScope ? params[i++] : undefined;
  const windowed = sql.includes("make_interval");
  const windowSeconds = windowed ? Number(params[i++]) : null;
  const rows = state.rows.filter(
    (row) =>
      row.user_id === userId &&
      row.feature === feature &&
      (!perScope || row.scope_id === scopeId) &&
      (windowSeconds === null || row.created_at > state.now - windowSeconds * 1000),
  );
  return { rows, next: i, windowSeconds };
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
    const { rows, next } = matching(state, text.slice(text.indexOf("where")), params, 3);
    const limit = Number(params[next]);
    const count = rows.length;
    await tick(); // another batch may run here; only the advisory lock keeps it out
    if (count >= limit) return [];
    const id = `00000000-0000-4000-8000-${String(nextId++).padStart(12, "0")}`;
    state.rows.push({ id, user_id: userId, feature, scope_id: scopeId, model: null, tokens_in: null, tokens_out: null, created_at: state.now });
    return [{ id }];
  }
  if (text.startsWith("select created_at + make_interval")) {
    const windowSeconds = Number(params[0]);
    const { rows, next } = matching(state, text, params, 1);
    const offset = Number(params[next]);
    const sorted = [...rows].sort((a, b) => b.created_at - a.created_at);
    const row = sorted[offset];
    return row ? [{ retry_at: new Date(row.created_at + windowSeconds * 1000).toISOString() }] : [];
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
    state.rows = state.rows.filter((row) => !(row.id === id && row.user_id === userId && row.model === null));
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
