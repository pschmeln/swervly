import { randomUUID } from "node:crypto";
import { and, eq, isNull, sql } from "drizzle-orm";
import { db } from "@/db";
import { advisorAccounts, coopFeedback, employers, users, type User } from "@/db/schema";
import { requireApprovedAdvisor, type ApprovedAdvisor } from "@/features/advisors/server";
import { ApiError } from "@/lib/api";
import { founderEmailsFrom, isFounderEmail } from "@/lib/founders";
import { buildAdvisorFeedback, isVisibleToAdvisor, type AdvisorFeedbackRow, type AdvisorFeedbackView } from "./release";

/**
 * The advisor's side of anonymous co-op feedback (P4, R1). The only advisor-facing reads of
 * coop_feedback go through here, and P6's stats and P7's chatbot tool reuse advisorCoopFeedback.
 *
 * - The school is always the advisor's own, from requireApprovedAdvisor (the session).
 * - The query never selects author_user_id. It selects a key salted fresh on every request, used
 *   only to count different students, and the author's email only where show_name is true.
 * - Rows written by advisors (any advisor_accounts row) or founders are left out, so they never
 *   count toward a threshold, even ones sent before they became advisors.
 * - Until P5's ADVISOR_FULL_ACCESS (L3), only founders who are approved advisors get the page.
 */

const NOT_FOUND = () => new ApiError(404, "not_found", "Not found.");

/** The server-side check for the advisor feedback page and endpoints. "Not found" otherwise. */
export async function requireFeedbackAdvisor(user: User): Promise<ApprovedAdvisor> {
  if (!isFounderEmail(user.email)) throw NOT_FOUND();
  return requireApprovedAdvisor(user);
}

async function schoolRows(schoolId: string): Promise<AdvisorFeedbackRow[]> {
  const salt = randomUUID();
  // Founder emails never hold a comma (founders.ts splits on it), so one joined parameter is exact.
  const founders = [...founderEmailsFrom(process.env.FOUNDER_EMAILS)].join(",");
  return db
    .select({
      id: coopFeedback.id,
      employerId: coopFeedback.employerId,
      employerListName: employers.name,
      employerName: coopFeedback.employerName,
      category: coopFeedback.category,
      body: coopFeedback.body,
      showName: coopFeedback.showName,
      createdAt: coopFeedback.createdAt,
      authorKey: sql<string>`md5(${coopFeedback.authorUserId}::text || ${salt})`,
      email: sql<string | null>`case when ${coopFeedback.showName} then ${users.email} end`,
    })
    .from(coopFeedback)
    .innerJoin(users, eq(users.id, coopFeedback.authorUserId))
    .leftJoin(employers, eq(employers.id, coopFeedback.employerId))
    .leftJoin(advisorAccounts, eq(advisorAccounts.userId, users.id))
    .where(
      and(
        eq(coopFeedback.schoolId, schoolId),
        eq(coopFeedback.status, "visible"),
        isNull(advisorAccounts.userId),
        sql`not (lower(${users.email}) = any(string_to_array(${founders}, ',')))`,
      ),
    );
}

/** What the advisor may see of their school's feedback right now. */
export async function advisorCoopFeedback(advisor: ApprovedAdvisor, now = new Date()): Promise<AdvisorFeedbackView> {
  return buildAdvisorFeedback(await schoolRows(advisor.school.id), now);
}

/**
 * Hide an item (abuse or spam). Only an item the advisor can see right now, at their own school:
 * anything else is "not found", so ids can't be probed. The author's own list then says so.
 */
export async function hideCoopFeedback(advisor: ApprovedAdvisor, id: string, now = new Date()): Promise<{ id: string }> {
  const view = await advisorCoopFeedback(advisor, now);
  if (!isVisibleToAdvisor(view, id)) throw NOT_FOUND();
  await db
    .update(coopFeedback)
    .set({ status: "hidden", updatedAt: now })
    .where(and(eq(coopFeedback.id, id), eq(coopFeedback.schoolId, advisor.school.id), eq(coopFeedback.status, "visible")));
  return { id };
}
