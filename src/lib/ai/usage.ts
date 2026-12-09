import { and, asc, eq, isNull, sql } from "drizzle-orm";
import { db } from "@/db";
import { aiUsage } from "@/db/schema";
import { resultRows } from "@/lib/db-errors";
import { reportFailure } from "@/lib/sentry";
import { CAPS, type AiFeature } from "./caps";
import { AiCapError } from "./errors";

/**
 * Cap reservations (D7, decision B). Neon HTTP has no interactive transactions, so a "count, then
 * call" check would let two requests at once both pass. Instead one db.batch (one transaction):
 *
 *   1. takes a transaction-scoped advisory lock on (user, feature[, scope]), so a second request
 *      for the same cap waits until the first one commits;
 *   2. inserts the ai_usage row only if the count in the window is still under the cap. Each
 *      statement in a READ COMMITTED transaction reads afresh, so after waiting for the lock it
 *      sees the other request's committed row;
 *   3. reads when the next slot frees, used only if the insert was refused.
 *
 * The row counts from the moment it is inserted. finishUsage records the model that answered and
 * the tokens; refundUsage deletes the row when the provider never answered (error or timeout).
 */

export type UsageLease = { id: string; userId: string };

function capFilter(userId: string, feature: AiFeature, scopeId: string | undefined) {
  const cap = CAPS[feature];
  return sql`user_id = ${userId}::uuid and feature = ${feature}${
    cap.perScope ? sql` and scope_id = ${scopeId}::uuid` : sql``
  }${cap.windowSeconds ? sql` and created_at > now() - make_interval(secs => ${cap.windowSeconds})` : sql``}`;
}

/** The SQL of one reservation batch, in order. Exported for tests. */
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

/** Reserves one call under the feature's cap, or throws AiCapError with when to try again. */
export async function reserveUsage(userId: string, feature: AiFeature, scopeId: string | undefined): Promise<UsageLease> {
  const statements = reservationStatements(userId, feature, scopeId);
  let inserted: { id: string }[];
  let retryRows: { retry_at: string | Date }[] = [];
  if (statements.retryAt) {
    const [, insertResult, retryResult] = await db.batch([
      db.execute(statements.lock),
      db.execute(statements.insert),
      db.execute(statements.retryAt),
    ]);
    inserted = resultRows<{ id: string }>(insertResult);
    retryRows = resultRows<{ retry_at: string | Date }>(retryResult);
  } else {
    const [, insertResult] = await db.batch([db.execute(statements.lock), db.execute(statements.insert)]);
    inserted = resultRows<{ id: string }>(insertResult);
  }
  const id = inserted[0]?.id;
  if (!id) {
    const retryAt = retryRows[0]?.retry_at;
    throw new AiCapError(retryAt ? new Date(retryAt) : null);
  }
  return { id, userId };
}

export type UsageResult = { model: string; tokensIn: number | null; tokensOut: number | null };

/** Records the model that answered and the tokens. A failure here never fails the student's request. */
export async function finishUsage(lease: UsageLease, result: UsageResult): Promise<void> {
  try {
    await db
      .update(aiUsage)
      .set({ model: result.model.slice(0, 200), tokensIn: result.tokensIn, tokensOut: result.tokensOut })
      .where(and(eq(aiUsage.id, lease.id), eq(aiUsage.userId, lease.userId)));
  } catch (error) {
    reportFailure("ai_usage_finish_failed", lease.userId, { error });
  }
}

/** Gives the slot back when no model answered (provider error or timeout). */
export async function refundUsage(lease: UsageLease): Promise<void> {
  try {
    await db
      .delete(aiUsage)
      .where(and(eq(aiUsage.id, lease.id), eq(aiUsage.userId, lease.userId), isNull(aiUsage.model)));
  } catch (error) {
    reportFailure("ai_usage_refund_failed", lease.userId, { error });
  }
}

/** The caller's own ai_usage rows, for the account export. */
export function aiUsageExportQuery(userId: string) {
  return db
    .select({
      feature: aiUsage.feature,
      scopeId: aiUsage.scopeId,
      model: aiUsage.model,
      tokensIn: aiUsage.tokensIn,
      tokensOut: aiUsage.tokensOut,
      createdAt: aiUsage.createdAt,
    })
    .from(aiUsage)
    .where(eq(aiUsage.userId, userId))
    .orderBy(asc(aiUsage.createdAt));
}
