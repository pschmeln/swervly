import { sql } from "drizzle-orm";
import { db } from "@/db";
import { ApiError } from "@/lib/api";
import { resultRows } from "@/lib/db-errors";

/** D3 / P4: at most this many anonymous co-op feedback items a day (UTC) per student. */
export const DAILY_FEEDBACK_LIMIT = 5;
export const RATE_ACTION = "coop_feedback";

export const RATE_LIMIT_MESSAGE = `You can send ${DAILY_FEEDBACK_LIMIT} feedback items a day. Try again tomorrow.`;

/**
 * Takes one of the student's daily slots, or throws 429. It reuses community_rate_buckets with its
 * own action name and a one-day window. One statement: the counter moves only while under the cap,
 * so two requests can't both slip past it, and deleting an item doesn't give the slot back.
 */
export async function takeFeedbackSlot(userId: string, now = new Date()): Promise<void> {
  const windowStart = new Date(Math.floor(now.getTime() / 86_400_000) * 86_400_000).toISOString();
  const result = await db.execute<{ count: number }>(sql`
    insert into community_rate_buckets (user_id, action, window_start, count)
    values (${userId}::uuid, ${RATE_ACTION}, ${windowStart}::timestamptz, 1)
    on conflict (user_id, action, window_start)
    do update set count = community_rate_buckets.count + 1
    where community_rate_buckets.count < ${DAILY_FEEDBACK_LIMIT}
    returning count
  `);
  if (resultRows(result).length === 0) throw new ApiError(429, "rate_limited", RATE_LIMIT_MESSAGE);
}
