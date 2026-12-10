import "server-only";
import { and, asc, eq, isNull } from "drizzle-orm";
import { db } from "@/db";
import { aiUsage } from "@/db/schema";
import { resultRows } from "@/lib/db-errors";
import { reportFailure } from "@/lib/sentry";
import type { AiFeature } from "./caps";
import { AiCapError } from "./errors";
import { reservationStatements, retryAtFrom, type ReservationState } from "./reserve-sql";

export { reservationStatements };

/**
 * Cap reservations (D7, decision B). Neon HTTP has no interactive transactions, so a "count, then
 * call" check would let two requests at once both pass. Instead one db.batch (one transaction):
 *
 *   1. takes a transaction-scoped advisory lock on (user, feature), not per scope, so a second
 *      request for the same feature waits until the first one commits, and a per-scope cap and
 *      its per-user backstop are checked under the same lock;
 *   2. inserts the ai_usage row only if the count in the window is still under the cap. Each
 *      statement in a READ COMMITTED transaction reads afresh, so after waiting for the lock it
 *      sees the other request's committed row;
 *   3. reads each limit's count and when its next slot frees, used only if the insert was refused.
 *
 * resume_bullets has two limits: 3 per plan (scope_id), and a backstop of 10 per user per 7 days
 * across all plans, so a new scope id can't reset the cap. Both are in the insert's condition.
 *
 * The row counts from the moment it is inserted. finishUsage records the model that answered and
 * the tokens; refundUsage deletes the row when the provider never answered (error or timeout).
 */

export type UsageLease = { id: string; userId: string };

/** Reserves one call under the feature's cap, or throws AiCapError with when to try again. */
export async function reserveUsage(userId: string, feature: AiFeature, scopeId: string | undefined): Promise<UsageLease> {
  const statements = reservationStatements(userId, feature, scopeId);
  const [, insertResult, stateResult] = await db.batch([
    db.execute(statements.lock),
    db.execute(statements.insert),
    db.execute(statements.state),
  ]);
  const id = resultRows<{ id: string }>(insertResult)[0]?.id;
  if (!id) throw new AiCapError(retryAtFrom(feature, resultRows<ReservationState>(stateResult)[0]));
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
