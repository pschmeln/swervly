import { randomUUID } from "node:crypto";
import { and, eq } from "drizzle-orm";
import { db } from "@/db";
import { coopFeedback, employers, rotations, type User } from "@/db/schema";
import { schoolForUser } from "@/features/advisors/access";
import { normalizeEmployerName } from "@/features/review/normalize";
import { ApiError } from "@/lib/api";
import { ALREADY_RELEASED, NO_SCHOOL_MESSAGE } from "./copy";
import { takeFeedbackSlot } from "./rate";
import { releasedAnonymousIds, type AdvisorFeedbackRow } from "./release";
import type { CoopFeedbackCategory, CoopFeedbackEdit, CoopFeedbackInput } from "./schemas";

/**
 * The student's side of anonymous co-op feedback (P4, L7). Every read, edit and delete filters by
 * the signed-in student's id (author_user_id). The school comes from their sign-in email domain,
 * never from the request. Free text is never logged.
 */

const NOT_FOUND = () => new ApiError(404, "not_found", "Not found.");

export type OwnFeedbackItem = {
  id: string;
  employerName: string;
  category: CoopFeedbackCategory;
  body: string;
  showName: boolean;
  hidden: boolean;
  /** Anonymous and already visible to advisors: text and category can't change. */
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

export async function createCoopFeedback(user: User, input: CoopFeedbackInput, now = new Date()): Promise<{ id: string }> {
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
 * Ids of the anonymous items advisors can see right now at one school, by the same rules as the
 * advisor page. Other students' author ids are used only to count students and never leave this
 * function: it returns item ids, nothing else.
 */
async function releasedIdsAt(schoolId: string, now: Date): Promise<Set<string>> {
  const rows = await db
    .select({
      id: coopFeedback.id,
      employerId: coopFeedback.employerId,
      employerName: coopFeedback.employerName,
      showName: coopFeedback.showName,
      createdAt: coopFeedback.createdAt,
      authorUserId: coopFeedback.authorUserId,
    })
    .from(coopFeedback)
    .where(and(eq(coopFeedback.schoolId, schoolId), eq(coopFeedback.status, "visible")));
  const forRelease: AdvisorFeedbackRow[] = rows.map((row) => ({
    id: row.id,
    employerId: row.employerId,
    employerListName: null,
    employerName: row.employerName,
    category: "other",
    body: "",
    showName: row.showName,
    createdAt: row.createdAt,
    authorKey: row.authorUserId,
    email: null,
  }));
  return releasedAnonymousIds(forRelease, now);
}

/** The signed-in student's own items, newest first, including ones an advisor hid. */
export async function listOwnCoopFeedback(userId: string, now = new Date()): Promise<OwnFeedbackItem[]> {
  const rows = await db
    .select({
      id: coopFeedback.id,
      schoolId: coopFeedback.schoolId,
      employerName: coopFeedback.employerName,
      category: coopFeedback.category,
      body: coopFeedback.body,
      showName: coopFeedback.showName,
      status: coopFeedback.status,
      createdAt: coopFeedback.createdAt,
    })
    .from(coopFeedback)
    .where(eq(coopFeedback.authorUserId, userId));
  const released = new Set<string>();
  for (const schoolId of new Set(rows.filter((row) => !row.showName && row.status === "visible").map((row) => row.schoolId))) {
    for (const id of await releasedIdsAt(schoolId, now)) released.add(id);
  }
  return rows
    .map((row) => ({
      id: row.id,
      employerName: row.employerName ?? "Employer",
      category: row.category as CoopFeedbackCategory,
      body: row.body,
      showName: row.showName,
      hidden: row.status === "hidden",
      locked: released.has(row.id),
      createdAt: row.createdAt,
    }))
    .sort((left, right) => right.createdAt.getTime() - left.createdAt.getTime());
}

function ownItem(userId: string, id: string) {
  return and(eq(coopFeedback.id, id), eq(coopFeedback.authorUserId, userId));
}

async function requireOwnItem(userId: string, id: string) {
  const [row] = await db
    .select({ id: coopFeedback.id, schoolId: coopFeedback.schoolId, category: coopFeedback.category, body: coopFeedback.body, showName: coopFeedback.showName, status: coopFeedback.status })
    .from(coopFeedback)
    .where(ownItem(userId, id))
    .limit(1);
  if (!row) throw NOT_FOUND();
  return row;
}

/**
 * Edits the category, text and "show my name". An advisor's hide stays. Once an anonymous item is
 * visible to advisors, its text and category are locked (409): a changed text could be matched to
 * whoever edited, and advisors keep seeing what was released. Ticking "show my name" still works.
 */
export async function updateOwnCoopFeedback(userId: string, id: string, input: CoopFeedbackEdit, now = new Date()): Promise<{ id: string }> {
  const row = await requireOwnItem(userId, id);
  const changesText = input.category !== row.category || input.body !== row.body;
  if (changesText && !row.showName && row.status === "visible" && (await releasedIdsAt(row.schoolId, now)).has(id)) {
    throw new ApiError(409, "already_released", ALREADY_RELEASED);
  }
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
