import { sql } from "drizzle-orm";
import { CAPS, type AiFeature } from "./caps";

/**
 * The SQL of one cap reservation, in batch order (decision B; see usage.ts). Pure: no database or
 * Sentry imports, so scripts/check-ai-cap-overlap.ts runs exactly these statements.
 */

function capFilter(userId: string, feature: AiFeature, scopeId: string | undefined) {
  const cap = CAPS[feature];
  return sql`user_id = ${userId}::uuid and feature = ${feature}${
    cap.perScope ? sql` and scope_id = ${scopeId}::uuid` : sql``
  }${cap.windowSeconds ? sql` and created_at > now() - make_interval(secs => ${cap.windowSeconds})` : sql``}`;
}

/** The SQL of one reservation batch, in order. Used by usage.ts, the tests and the overlap script. */
export function reservationStatements(userId: string, feature: AiFeature, scopeId: string | undefined) {
  const cap = CAPS[feature];
  if (cap.perScope && !scopeId) throw new Error(`ai_scope_required:${feature}`);
  const lockKey = cap.perScope ? `ai_usage:${userId}:${feature}:${scopeId}` : `ai_usage:${userId}:${feature}`;
  const where = capFilter(userId, feature, scopeId);
  return {
    lock: sql`select pg_advisory_xact_lock(hashtextextended(${lockKey}, 0))`,
    insert: sql`insert into ai_usage (user_id, feature, scope_id)
      select ${userId}::uuid, ${feature}, ${cap.perScope ? scopeId! : null}::uuid
      where (select count(*) from ai_usage where ${where}) < ${cap.limit}
      returning id`,
    retryAt: cap.windowSeconds
      ? sql`select created_at + make_interval(secs => ${cap.windowSeconds}) as retry_at
          from ai_usage where ${where}
          order by created_at desc offset ${cap.limit - 1} limit 1`
      : null,
  };
}
