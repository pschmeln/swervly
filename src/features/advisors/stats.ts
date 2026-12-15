import { and, asc, eq, inArray, sql, type SQL } from "drizzle-orm";
import { z } from "zod";
import { db } from "@/db";
import {
  advisorAccounts,
  advisorRoster,
  careerAtlasMarks,
  employers,
  rotations,
  schoolDomains,
  users,
} from "@/db/schema";
import { getProjectsForUsers, getSkillGapCounts, type ProjectSummary, type SkillGapCount } from "@/features/action/read";
import { fullAccessStudent, logListViews } from "@/features/advisors/access";
import { optedInRosterIds } from "@/features/advisors/roster";
import type { ApprovedAdvisor } from "@/features/advisors/server";
import { advisorCoopFeedback } from "@/features/coop-feedback/advisor";
import { CATEGORY_LABELS } from "@/features/coop-feedback/copy";
import type { AdvisorFeedbackView } from "@/features/coop-feedback/release";
import { COOP_FEEDBACK_CATEGORIES } from "@/features/coop-feedback/schemas";
import { chosenDirectionView } from "@/features/direction/chosen";
import { isWouldReturn, wouldGoBackByStudent } from "@/features/review/would-return";
import { ApiError } from "@/lib/api";
import { emailHashSecret, emailHmac } from "@/lib/email-hash";

/**
 * Advisor group stats (P6). One cohort, always this advisor's school from the session:
 * - full access, whole school: the same students as the P5 list
 * - full access, My caseload: that list intersected with this school's roster
 * - no full access: opted-in roster students only. A caseload flag does not widen this.
 *
 * Skill gaps and projects come from read.ts. An empty result is "no project data".
 * Anonymous feedback comes from advisorCoopFeedback, then category totals only.
 * The inactive list is the named student list, and it is written to the view log
 * the same way as the P5 student list.
 */

const StatsOptions = z.object({ caseload: z.boolean() }).strict();

export const INACTIVE_DAYS = 30;
const DAY_MS = 86_400_000;
const INACTIVE_MS = INACTIVE_DAYS * DAY_MS;
export const BIGGEST_GAP_LIMIT = 5;

type CohortStudent = { id: string; email: string; activeAt: Date };
type Cohort =
  | { available: false; reason: "caseload" | "roster" }
  | { available: true; scope: "school" | "caseload" | "roster"; students: CohortStudent[] };

export type DirectionCount = { label: string; students: number };
export type SkillGapGroup = {
  occupationId: string;
  direction: string;
  skills: { skillId: string; name: string; studentsWithGap: number; avgGap: number }[];
};
export type ProjectCounts = {
  started: number;
  onTrack: number;
  finished: number;
  madeHarder: number;
  madeEasier: number;
  medianHoursPerWeek: number | null;
};
export type CompanyGoBack = {
  company: string;
  students: number;
  yes: number;
  maybe: number;
  no: number;
  percentYes: number;
};
export type InactiveStudent = { id: string; email: string; days: number };
export type FeedbackCategoryCount = { label: string; count: number };

export type AdvisorStatsReady = {
  available: true;
  scope: "school" | "caseload" | "roster";
  studentCount: number;
  directions: DirectionCount[];
  withoutDirection: number;
  /** Null when read.ts returned nothing to count. */
  gaps: SkillGapGroup[] | null;
  /** Null when read.ts returned nothing to count. */
  projects: ProjectCounts | null;
  inactive: InactiveStudent[];
  wouldGoBack: CompanyGoBack[];
  /** Null without full access. Category totals only. */
  feedback: FeedbackCategoryCount[] | null;
};

export type AdvisorStatsView = { available: false; reason: "caseload" | "roster" } | AdvisorStatsReady;

export function median(values: readonly number[]): number | null {
  if (values.length === 0) return null;
  const sorted = [...values].sort((left, right) => left - right);
  const mid = Math.floor(sorted.length / 2);
  const right = sorted[mid];
  if (right === undefined) return null;
  if (sorted.length % 2 === 1) return right;
  const left = sorted[mid - 1];
  if (left === undefined) return null;
  return (left + right) / 2;
}

/** One row per direction, including a direction only one student chose. */
export function chosenDirections(nodeIds: readonly (string | null | undefined)[]): { rows: DirectionCount[]; withoutDirection: number } {
  const counts = new Map<string, number>();
  let withoutDirection = 0;
  for (const nodeId of nodeIds) {
    if (!nodeId) {
      withoutDirection += 1;
      continue;
    }
    const label = chosenDirectionView(nodeId)?.title ?? nodeId;
    counts.set(label, (counts.get(label) ?? 0) + 1);
  }
  const rows = [...counts.entries()]
    .sort((left, right) => right[1] - left[1] || left[0].localeCompare(right[0]))
    .map(([label, students]) => ({ label, students }));
  return { rows, withoutDirection };
}

/** Biggest positive gaps per direction. At most `limit` skills in each direction. */
export function biggestSkillGaps(rows: readonly SkillGapCount[], limit = BIGGEST_GAP_LIMIT): SkillGapGroup[] {
  const grouped = new Map<string, SkillGapCount[]>();
  for (const row of rows) {
    if (!(row.studentsWithGap > 0) || !(row.avgGap > 0) || row.name.trim() === "") continue;
    const list = grouped.get(row.occupationId) ?? [];
    const index = list.findIndex((item) => item.skillId === row.skillId);
    const current = index === -1 ? undefined : list[index];
    if (!current) list.push(row);
    else if (row.avgGap > current.avgGap || (row.avgGap === current.avgGap && row.studentsWithGap > current.studentsWithGap)) list[index] = row;
    grouped.set(row.occupationId, list);
  }
  const groups = [...grouped.entries()].map(([occupationId, skills]) => {
    const sorted = [...skills].sort(
      (left, right) => right.avgGap - left.avgGap || right.studentsWithGap - left.studentsWithGap || left.name.localeCompare(right.name),
    );
    return {
      occupationId,
      direction: chosenDirectionView(occupationId)?.title ?? (occupationId === "" ? "No direction" : occupationId),
      skills: sorted.slice(0, limit).map((skill) => ({
        skillId: skill.skillId,
        name: skill.name,
        studentsWithGap: skill.studentsWithGap,
        avgGap: skill.avgGap,
      })),
    };
  });
  return groups.sort((left, right) => (right.skills[0]?.avgGap ?? 0) - (left.skills[0]?.avgGap ?? 0) || left.direction.localeCompare(right.direction));
}

/**
 * Started: left draft, or already has a start date. On track: active projects only.
 * Harder and easier: the latest check-in said too hard or too easy.
 */
export function projectCounts(projects: readonly ProjectSummary[]): ProjectCounts {
  let started = 0;
  let onTrack = 0;
  let finished = 0;
  let madeHarder = 0;
  let madeEasier = 0;
  const hours: number[] = [];
  for (const project of projects) {
    if (project.status === "active" || project.status === "done" || project.startedAt !== null) started += 1;
    if (project.status === "active" && project.onTrack) onTrack += 1;
    if (project.status === "done") finished += 1;
    if (project.lastDifficulty === "too_hard") madeHarder += 1;
    if (project.lastDifficulty === "too_easy") madeEasier += 1;
    if (typeof project.hoursPerWeek === "number" && Number.isFinite(project.hoursPerWeek) && project.hoursPerWeek >= 0) hours.push(project.hoursPerWeek);
  }
  return { started, onTrack, finished, madeHarder, madeEasier, medianHoursPerWeek: median(hours) };
}

/** Inactive when the latest activity is 30 days old or older. One row per student, no minimum. */
export function listInactive(students: readonly CohortStudent[], now: Date): InactiveStudent[] {
  return students
    .flatMap((student) => {
      const elapsed = now.getTime() - student.activeAt.getTime();
      if (!(elapsed >= INACTIVE_MS)) return [];
      return [{ id: student.id, email: student.email, days: Math.floor(elapsed / DAY_MS) }];
    })
    .sort((left, right) => right.days - left.days || left.email.localeCompare(right.email) || left.id.localeCompare(right.id));
}

/** Each student counts once per company, by the answer on their latest co-op there. No minimum. */
export function wouldGoBackByCompany(
  rows: readonly { userId: string; company: string; wouldReturn: string; rotationNumber: number }[],
): CompanyGoBack[] {
  const byCompany = new Map<string, { userId: string; wouldReturn: "yes" | "maybe" | "no"; rotationNumber: number }[]>();
  for (const row of rows) {
    if (!isWouldReturn(row.wouldReturn)) continue;
    const company = row.company.trim();
    if (company === "") continue;
    const list = byCompany.get(company) ?? [];
    list.push({ userId: row.userId, wouldReturn: row.wouldReturn, rotationNumber: row.rotationNumber });
    byCompany.set(company, list);
  }
  return [...byCompany.entries()]
    .map(([company, answers]) => ({ company, ...wouldGoBackByStudent(answers) }))
    .sort((left, right) => left.company.localeCompare(right.company));
}

/**
 * Category totals for anonymous items already in an advisor view. Items with an email are signed
 * and are not counted. Employers below the threshold never appear in that view, so they add nothing.
 * The result has no employer name, author, or email.
 */
export function anonymousCategoryCounts(view: AdvisorFeedbackView): FeedbackCategoryCount[] {
  const counts = new Map<string, number>(COOP_FEEDBACK_CATEGORIES.map((category) => [category, 0]));
  for (const group of view.groups) {
    for (const item of group.items) {
      if (item.email) continue;
      counts.set(item.category, (counts.get(item.category) ?? 0) + 1);
    }
  }
  return COOP_FEEDBACK_CATEGORIES.map((category) => ({ label: CATEGORY_LABELS[category], count: counts.get(category) ?? 0 }));
}

/**
 * Latest change on the account, profile, quiz, co-op, review, or career-map row.
 * Project rows stay behind the read layer, which has no last-active time.
 * Table names are written out: Drizzle drops qualifiers on column objects inside this select,
 * and an unqualified join of reviews and rotations is ambiguous.
 */
function latestActivity() {
  return sql<Date>`greatest(
    "users"."updated_at",
    coalesce((select max("profiles"."updated_at") from "profiles" where "profiles"."user_id" = "users"."id"), "users"."updated_at"),
    coalesce((select max("assessments"."taken_at") from "assessments" where "assessments"."user_id" = "users"."id"), "users"."updated_at"),
    coalesce((select max("rotations"."updated_at") from "rotations" where "rotations"."user_id" = "users"."id"), "users"."updated_at"),
    coalesce((select max("reviews"."updated_at") from "reviews" inner join "rotations" as "review_rotation" on "review_rotation"."id" = "reviews"."rotation_id" where "review_rotation"."user_id" = "users"."id"), "users"."updated_at"),
    coalesce((select max("career_atlas_marks"."updated_at") from "career_atlas_marks" where "career_atlas_marks"."user_id" = "users"."id"), "users"."updated_at"),
    coalesce((select max("career_atlas_answers"."updated_at") from "career_atlas_answers" where "career_atlas_answers"."user_id" = "users"."id"), "users"."updated_at")
  )`.as("active_at");
}

function inThisSchool(schoolId: string) {
  return sql`exists (select 1 from ${schoolDomains} where ${schoolDomains.schoolId} = ${schoolId} and ${schoolDomains.domain} = ${users.school})`;
}

/** Any advisor account, matching the roster stats. Full access excludes only approved advisors. */
function notAnAdvisor() {
  return sql`not exists (select 1 from ${advisorAccounts} where ${advisorAccounts.userId} = ${users.id})`;
}

function asDate(value: unknown): Date | null {
  if (value instanceof Date && !Number.isNaN(value.getTime())) return value;
  if (typeof value === "string" || typeof value === "number") {
    const date = new Date(value);
    if (!Number.isNaN(date.getTime())) return date;
  }
  return null;
}

function mustSql(value: SQL | undefined): SQL {
  if (!value) throw new Error("missing query");
  return value;
}

async function selectStudents(where: SQL, now: Date): Promise<CohortStudent[]> {
  const rows = await db
    .select({ id: users.id, email: users.email, activeAt: latestActivity() })
    .from(users)
    .where(where)
    .orderBy(asc(users.email), asc(users.id));
  return rows.map((row) => ({ id: row.id, email: row.email, activeAt: asDate(row.activeAt) ?? now }));
}

async function rosterHashes(schoolId: string): Promise<Set<string>> {
  const rows = await db.select({ emailHmac: advisorRoster.emailHmac }).from(advisorRoster).where(eq(advisorRoster.schoolId, schoolId));
  return new Set(rows.map((row) => row.emailHmac));
}

async function loadCohort(advisor: ApprovedAdvisor, caseload: boolean, now: Date): Promise<Cohort> {
  if (!advisor.fullAccess) {
    const secret = emailHashSecret();
    if (secret === null) return { available: false, reason: "roster" };
    const ids = await optedInRosterIds(advisor.school.id, secret);
    if (ids.length === 0) return { available: true, scope: "roster", students: [] };
    const students = await selectStudents(mustSql(and(inArray(users.id, ids), inThisSchool(advisor.school.id), notAnAdvisor())), now);
    return { available: true, scope: "roster", students };
  }
  if (caseload && emailHashSecret() === null) return { available: false, reason: "caseload" };
  const students = await selectStudents(mustSql(fullAccessStudent(advisor.school.id)), now);
  if (!caseload) return { available: true, scope: "school", students };
  const secret = emailHashSecret();
  if (secret === null) return { available: false, reason: "caseload" };
  const hashes = await rosterHashes(advisor.school.id);
  return { available: true, scope: "caseload", students: students.filter((student) => hashes.has(emailHmac(student.email, secret))) };
}

async function loadMarks(schoolId: string, ids: string[]): Promise<{ userId: string; nodeId: string }[]> {
  return db
    .select({ userId: careerAtlasMarks.userId, nodeId: careerAtlasMarks.nodeId })
    .from(careerAtlasMarks)
    .innerJoin(users, eq(users.id, careerAtlasMarks.userId))
    .where(mustSql(and(inArray(careerAtlasMarks.userId, ids), eq(careerAtlasMarks.mark, "pursuing"), inThisSchool(schoolId))));
}

async function loadReviews(schoolId: string, ids: string[]): Promise<{ userId: string; company: string; wouldReturn: string; rotationNumber: number }[]> {
  return db
    .select({
      userId: rotations.userId,
      company: employers.name,
      wouldReturn: rotations.wouldReturn,
      rotationNumber: rotations.rotationNumber,
    })
    .from(rotations)
    .innerJoin(employers, eq(employers.id, rotations.employerId))
    .innerJoin(users, eq(users.id, rotations.userId))
    .where(mustSql(and(inArray(rotations.userId, ids), inThisSchool(schoolId))));
}

/**
 * `input` is only `{ caseload }`. The advisor, and therefore the school, comes from the session.
 * A bad shape, including a user id or a school id, is rejected before any query.
 */
export async function loadAdvisorStats(advisor: ApprovedAdvisor, input: unknown, now = new Date()): Promise<AdvisorStatsView> {
  const parsed = StatsOptions.safeParse(input);
  if (!parsed.success) throw new ApiError(400, "invalid_body", "That request isn't valid.");
  const cohort = await loadCohort(advisor, parsed.data.caseload, now);
  if (!cohort.available) return { available: false, reason: cohort.reason };

  const ids = cohort.students.map((student) => student.id);
  const [markRows, reviewRows, gapRows, projectRows, feedbackView] = await Promise.all([
    ids.length > 0 ? loadMarks(advisor.school.id, ids) : Promise.resolve([]),
    ids.length > 0 ? loadReviews(advisor.school.id, ids) : Promise.resolve([]),
    ids.length > 0 ? getSkillGapCounts(ids) : Promise.resolve([]),
    ids.length > 0 ? getProjectsForUsers(ids) : Promise.resolve([]),
    advisor.fullAccess ? advisorCoopFeedback(advisor, now) : Promise.resolve(null),
  ]);
  const marks = new Map(markRows.map((row) => [row.userId, row.nodeId]));
  const directions = chosenDirections(cohort.students.map((student) => marks.get(student.id) ?? null));
  const inactive = listInactive(cohort.students, now);
  if (inactive.length > 0) await logListViews(advisor, inactive.map((student) => student.id));
  return {
    available: true,
    scope: cohort.scope,
    studentCount: cohort.students.length,
    directions: directions.rows,
    withoutDirection: directions.withoutDirection,
    gaps: gapRows.length === 0 ? null : biggestSkillGaps(gapRows),
    projects: projectRows.length === 0 ? null : projectCounts(projectRows),
    inactive,
    wouldGoBack: wouldGoBackByCompany(reviewRows),
    feedback: feedbackView ? anonymousCategoryCounts(feedbackView) : null,
  };
}
