import { randomUUID } from "node:crypto";
import { and, eq } from "drizzle-orm";
import { db } from "@/db";
import { advisorAccounts, coopFeedback, employers, rotations, type User } from "@/db/schema";
import { schoolForUser } from "@/features/advisors/access";
import { normalizeEmployerName } from "@/features/review/normalize";
import { ApiError } from "@/lib/api";
import { isFounderEmail } from "@/lib/founders";
import { ADVISORS_CANT_SEND, ALREADY_RELEASED, NAME_ALREADY_SHOWN, NO_SCHOOL_MESSAGE } from "./copy";
import { takeFeedbackSlot } from "./rate";
import { latestRelease } from "./release";
import type { CoopFeedbackCategory, CoopFeedbackEdit, CoopFeedbackInput } from "./schemas";

/**
 * The student's side of anonymous co-op feedback (P4, L7). Every read, edit and delete filters by
 * the signed-in student's id (author_user_id). The school comes from their sign-in email domain,
 * never from the request. Free text is never logged.
 *
 * Nothing here reads another student's rows. Whether an item is locked depends only on the
 * student's own row and the clock, so neither the list nor a 409 can tell anyone what others did.
 */

const NOT_FOUND = () => new ApiError(404, "not_found", "Not found.");

export type OwnFeedbackItem = {
  id: string;
  employerName: string;
  category: CoopFeedbackCategory;
  body: string;
  showName: boolean;
  hidden: boolean;
  /** Anonymous and sent before the latest weekly release, so it may be visible: text and category can't change. */
  locked: boolean;
  createdAt: Date;
};

async function resolveEmployer(userId: string, employer: CoopFeedbackInput["employer"]): Promise<{ employerId: string | null; employerName: string }> {
  if (employer.kind === "rotation") {
    const [row] = await db
      .select({ employerId: rotations.employerId, name: employers.name })
      .from(rotations)
      .innerJoin(employers, eq(employers.id, rotations.employerId))
      .where(and(eq(rotations.id, employer.rotationId), eq(rotations.userId, userId)))
      .limit(1);
    if (!row) throw NOT_FOUND();
    return { employerId: row.employerId, employerName: row.name };
  }
  // "Other": join the listed employer of the same name, so one company doesn't split into two groups.
  const [match] = await db
    .select({ id: employers.id, name: employers.name })
    .from(employers)
    .where(and(eq(employers.normalizedName, normalizeEmployerName(employer.name)), eq(employers.status, "approved")))
    .limit(1);
  return match ? { employerId: match.id, employerName: match.name } : { employerId: null, employerName: employer.name };
}

/** Advisors (any advisor_accounts row, whatever its status) and founders can't send feedback. */
export async function isAdvisorOrFounder(user: User): Promise<boolean> {
  if (isFounderEmail(user.email)) return true;
  const [row] = await db.select({ userId: advisorAccounts.userId }).from(advisorAccounts).where(eq(advisorAccounts.userId, user.id)).limit(1);
  return Boolean(row);
}

export async function createCoopFeedback(user: User, input: CoopFeedbackInput, now = new Date()): Promise<{ id: string }> {
  // Their items could pair with one student's lone item to fill a batch, so they never write any.
  if (await isAdvisorOrFounder(user)) throw new ApiError(403, "advisors_cant_send", ADVISORS_CANT_SEND);
  const school = await schoolForUser(user);
  if (!school) throw new ApiError(404, "school_not_set_up", NO_SCHOOL_MESSAGE);
  const { employerId, employerName } = await resolveEmployer(user.id, input.employer);
  await takeFeedbackSlot(user.id, now);
  const id = randomUUID();
  await db.insert(coopFeedback).values({
    id,
    schoolId: school.id,
    authorUserId: user.id,
    employerId,
    employerName,
    category: input.category,
    body: input.body,
    showName: input.showName,
    status: "visible",
    createdAt: now,
    updatedAt: now,
  });
  return { id };
}

/**
 * Locked: anonymous, not hidden, and sent before the latest Monday release, so advisors may have
 * seen it. From this row alone, never from other students' rows.
 */
export function isLocked(row: { showName: boolean; status: string; createdAt: Date }, now: Date): boolean {
  return !row.showName && row.status === "visible" && row.createdAt.getTime() < latestRelease(now).getTime();
}

/** The signed-in student's own items, newest first, including ones an advisor hid. */
export async function listOwnCoopFeedback(userId: string, now = new Date()): Promise<OwnFeedbackItem[]> {
  const rows = await db
    .select({
      id: coopFeedback.id,
      employerName: coopFeedback.employerName,
      category: coopFeedback.category,
      body: coopFeedback.body,
      showName: coopFeedback.showName,
      status: coopFeedback.status,
      createdAt: coopFeedback.createdAt,
    })
    .from(coopFeedback)
    .where(eq(coopFeedback.authorUserId, userId));
  return rows
    .map((row) => ({
      id: row.id,
      employerName: row.employerName ?? "Employer",
      category: row.category as CoopFeedbackCategory,
      body: row.body,
      showName: row.showName,
      hidden: row.status === "hidden",
      locked: isLocked(row, now),
      createdAt: row.createdAt,
    }))
    .sort((left, right) => right.createdAt.getTime() - left.createdAt.getTime());
}

function ownItem(userId: string, id: string) {
  return and(eq(coopFeedback.id, id), eq(coopFeedback.authorUserId, userId));
}

async function requireOwnItem(userId: string, id: string) {
  const [row] = await db
    .select({
      id: coopFeedback.id,
      category: coopFeedback.category,
      body: coopFeedback.body,
      showName: coopFeedback.showName,
      status: coopFeedback.status,
      createdAt: coopFeedback.createdAt,
    })
    .from(coopFeedback)
    .where(ownItem(userId, id))
    .limit(1);
  if (!row) throw NOT_FOUND();
  return row;
}

/**
 * Edits the category, text and "show my name". An advisor's hide stays.
 * - A locked item's text and category can't change (409): a changed text could be matched to
 *   whoever edited, and advisors keep seeing what was released. Ticking "show my name" still works.
 * - "Show my name" is one-way (409 on true to false): advisors may have seen the email, and an
 *   unticked item must never count as anonymous.
 */
export async function updateOwnCoopFeedback(userId: string, id: string, input: CoopFeedbackEdit, now = new Date()): Promise<{ id: string }> {
  const row = await requireOwnItem(userId, id);
  if (row.showName && !input.showName) throw new ApiError(409, "name_already_shown", NAME_ALREADY_SHOWN);
  const changesText = input.category !== row.category || input.body !== row.body;
  if (changesText && isLocked(row, now)) throw new ApiError(409, "already_released", ALREADY_RELEASED);
  await db
    .update(coopFeedback)
    .set({ category: input.category, body: input.body, showName: input.showName, updatedAt: new Date() })
    .where(ownItem(userId, id));
  return { id };
}

export async function deleteOwnCoopFeedback(userId: string, id: string): Promise<{ id: string }> {
  await requireOwnItem(userId, id);
  await db.delete(coopFeedback).where(ownItem(userId, id));
  return { id };
}
