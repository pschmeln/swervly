import { asc, eq } from "drizzle-orm";
import { db } from "@/db";
import { advisorChatMessages, coopFeedback, employers, schools } from "@/db/schema";

/**
 * Account-export queries for migration 0015's advisor tables. Each one reads only the caller's own
 * rows. Every user's export runs them, advisor or not.
 */

/** Anonymous co-op feedback the caller wrote, whether or not it's visible to advisors yet. */
export function coopFeedbackExportQuery(userId: string) {
  return db
    .select({
      id: coopFeedback.id,
      school: schools.name,
      employerId: coopFeedback.employerId,
      employer: employers.name,
      employerName: coopFeedback.employerName,
      category: coopFeedback.category,
      body: coopFeedback.body,
      showName: coopFeedback.showName,
      status: coopFeedback.status,
      createdAt: coopFeedback.createdAt,
      updatedAt: coopFeedback.updatedAt,
    })
    .from(coopFeedback)
    .innerJoin(schools, eq(schools.id, coopFeedback.schoolId))
    .leftJoin(employers, eq(employers.id, coopFeedback.employerId))
    .where(eq(coopFeedback.authorUserId, userId))
    .orderBy(asc(coopFeedback.createdAt));
}

/** The caller's own advisor-assistant messages (empty for anyone who never used it). */
export function advisorChatExportQuery(userId: string) {
  return db
    .select({
      threadId: advisorChatMessages.threadId,
      role: advisorChatMessages.role,
      content: advisorChatMessages.content,
      toolCalls: advisorChatMessages.toolCalls,
      createdAt: advisorChatMessages.createdAt,
    })
    .from(advisorChatMessages)
    .where(eq(advisorChatMessages.advisorUserId, userId))
    .orderBy(asc(advisorChatMessages.createdAt));
}
