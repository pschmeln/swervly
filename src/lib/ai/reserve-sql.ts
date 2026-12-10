import { sql, type SQL } from "drizzle-orm";
import { CAPS, type AiFeature } from "./caps";

/**
 * The SQL of one cap reservation, in batch order (decision B; see usage.ts). Pure: no database or
 * Sentry imports, so scripts/check-ai-cap-overlap.ts runs exactly these statements.
 */

type Filter = { scopeId?: string; windowSeconds: number | null };

function filterSql(userId: string, feature: AiFeature, f: Filter): SQL {
  return sql`user_id = ${userId}::uuid and feature = ${feature}${
    f.scopeId !== undefined ? sql` and scope_id = ${f.scopeId}::uuid` : sql``
  }${f.windowSeconds ? sql` and created_at > now() - make_interval(secs => ${f.windowSeconds})` : sql``}`;
}

/** When the next slot frees under one limit: the limit-th newest counted row leaves the window. */
function retrySql(userId: string, feature: AiFeature, f: Filter, limit: number): SQL {
  if (!f.windowSeconds) return sql`null::timestamptz`;
  return sql`(select created_at + make_interval(secs => ${f.windowSeconds}) from ai_usage where ${filterSql(userId, feature, f)}
    order by created_at desc offset ${limit - 1} limit 1)`;
}

/**
 * The three statements of one reservation batch, in order. The lock is per user and feature (not
 * per scope), so a cap and its per-user backstop are checked under the same lock.
 */
export function reservationStatements(userId: string, feature: AiFeature, scopeId: string | undefined) {
  const cap = CAPS[feature];
  if (cap.perScope && !scopeId) throw new Error(`ai_scope_required:${feature}`);
  const main: Filter = { scopeId: cap.perScope ? scopeId : undefined, windowSeconds: cap.windowSeconds };
  const backstop: Filter | null = cap.backstop ? { windowSeconds: cap.backstop.windowSeconds } : null;
  const backstopLimit = cap.backstop?.limit ?? 0;
  return {
    lock: sql`select pg_advisory_xact_lock(hashtextextended(${`ai_usage:${userId}:${feature}`}, 0))`,
    insert: sql`insert into ai_usage (user_id, feature, scope_id)
      select ${userId}::uuid, ${feature}, ${cap.perScope ? scopeId! : null}::uuid
      where (select count(*) from ai_usage where ${filterSql(userId, feature, main)}) < ${cap.limit}${
        backstop ? sql` and (select count(*) from ai_usage where ${filterSql(userId, feature, backstop)}) < ${backstopLimit}` : sql``
      }
      returning id`,
    /** Read after the insert; used only when it was refused, to say which limit and when. */
    state: sql`select (select count(*)::int from ai_usage where ${filterSql(userId, feature, main)}) as main_count,
      ${retrySql(userId, feature, main, cap.limit)} as main_retry_at,
      ${backstop ? sql`(select count(*)::int from ai_usage where ${filterSql(userId, feature, backstop)})` : sql`0`} as backstop_count,
      ${backstop ? retrySql(userId, feature, backstop, backstopLimit) : sql`null::timestamptz`} as backstop_retry_at`,
  };
}

export type ReservationState = {
  main_count: number | string;
  main_retry_at: string | Date | null;
  backstop_count: number | string;
  backstop_retry_at: string | Date | null;
};

/**
 * When the caller can try again after a refusal: the latest time among the limits that are full.
 * null if a full limit never resets (resume bullets on one plan).
 */
export function retryAtFrom(feature: AiFeature, state: ReservationState | undefined): Date | null {
  const cap = CAPS[feature];
  if (!state) return null;
  const full: (string | Date | null)[] = [];
  if (Number(state.main_count) >= cap.limit) full.push(state.main_retry_at);
  if (cap.backstop && Number(state.backstop_count) >= cap.backstop.limit) full.push(state.backstop_retry_at);
  if (full.length === 0 || full.some((t) => t === null)) return null;
  return new Date(Math.max(...full.map((t) => new Date(t as string | Date).getTime())));
}
