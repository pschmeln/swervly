import { tool } from "@/lib/ai/tool";
import { and, asc, desc, eq, sql, type SQL } from "drizzle-orm";
import { z } from "zod";
import { INSTRUMENT } from "@/content/mini-ipip";
import { db } from "@/db";
import type { AdvisorDb } from "@/db/advisor-readonly";
import { advisorReadonlyDb } from "@/db/advisor-readonly";
import {
  advisorAccounts,
  advisorViewLog,
  assessments,
  careerAtlasMarks,
  employers,
  profiles,
  reviews as reviewTable,
  rotations,
  schoolDomains,
  schools,
  users,
  type User,
} from "@/db/schema";
import { getProjectsForUsers, getSkillGapCounts, type ProjectSummary } from "@/features/action/read";
import { advisorCoopFeedback } from "@/features/coop-feedback/advisor";
import { careerRoleLabel } from "@/features/direction/career-roles";
import { chosenDirectionView } from "@/features/direction/chosen";
import { displayMajor } from "@/features/majors/selection";
import { archetypeFor } from "@/features/profile/archetype";
import { GOAL_OPTIONS } from "@/features/profile/components/options";
import { scoresFromStored } from "@/features/profile/scoring";
import { wrapAsData } from "@/lib/ai/prompt";
import { ApiError } from "@/lib/api";
import { fullAccessStudent, logListViews } from "@/features/advisors/access";
import {
  approvedMajorName,
  COHORT_GROUP_BY,
  COHORT_GROUP_CAP,
  COHORT_MEASURES,
  cohortGroups,
  loadCohortFacts,
  onSchoolRoster,
  schoolRoster,
  type CohortFilters,
  type CohortGroupBy,
  type CohortMeasure,
} from "@/features/advisors/cohort";
import { FULL_VIEW_FIELD_IDS } from "@/features/advisors/consent";
import { fullAccessFor } from "@/features/advisors/full-access";
import type { ApprovedAdvisor } from "@/features/advisors/server";

/**
 * Read-only advisor tools (P7). Every tool checks the advisor again on the read-only client.
 * The school comes from that check, never from the model. Inputs reject unknown keys.
 * View-log inserts use the writer database. The read-only client is never written.
 */

export const TOOL_ROW_CAP = 100;

const NOT_FOUND = () => new ApiError(404, "not_found", "Not found.");
const REVIEW_FIELDS = ["coops", "ratings"] as const;
const SKILL_FIELDS = ["skills"] as const;
const PROJECT_FIELDS = ["projects"] as const;

const yearInput = z.union([z.literal(1), z.literal(2), z.literal(3), z.literal(4), z.literal(5)]);
const majorIdInput = z.uuid();
const studentFilters = {
  caseload: z.boolean().optional().describe("True: only students on your roster."),
  majorId: majorIdInput.optional().describe("Approved catalog major id. Not a major name."),
  year: yearInput.optional().describe("School year, 1 through 5."),
};

export const listStudentsInput = z.object({ ...studentFilters, page: z.number().int().min(1).max(100).optional() }).strict();
export const getStudentInput = z.object({ studentId: z.uuid() }).strict();
export const cohortStatsInput = z.object({
  measure: z.enum(COHORT_MEASURES),
  groupBy: z.enum(COHORT_GROUP_BY),
  ...studentFilters,
}).strict();
export const skillGapsInput = z.object({ studentId: z.uuid().optional(), ...studentFilters }).strict();
export const projectsInput = z.object({ studentId: z.uuid().optional(), ...studentFilters }).strict();
export const reviewsInput = z.object({ studentId: z.uuid().optional(), employerId: z.uuid().optional() }).strict();
export const anonymousFeedbackInput = z.object({}).strict();

export type ListStudentsInput = z.infer<typeof listStudentsInput>;
export type GetStudentInput = z.infer<typeof getStudentInput>;
export type CohortStatsInput = z.infer<typeof cohortStatsInput>;
export type SkillGapsInput = z.infer<typeof skillGapsInput>;
export type ProjectsInput = z.infer<typeof projectsInput>;
export type ReviewsInput = z.infer<typeof reviewsInput>;

const GOAL_LABEL = new Map<string, string>(GOAL_OPTIONS.map((option) => [option.value, option.label]));

function mustSql(value: SQL | undefined): SQL {
  if (!value) throw new Error("missing query");
  return value;
}

function termLabel(season: string, year: number): string {
  return `${season[0]?.toUpperCase() ?? ""}${season.slice(1)} ${year}`;
}

function fieldsLiteral(fields: readonly string[]): string {
  return `{${fields.join(",")}}`;
}

async function requireToolAdvisor(user: User, client: AdvisorDb): Promise<ApprovedAdvisor> {
  if (!user.school) throw NOT_FOUND();
  const [row] = await client
    .select({ displayName: advisorAccounts.displayName, id: schools.id, name: schools.name })
    .from(advisorAccounts)
    .innerJoin(schools, eq(schools.id, advisorAccounts.schoolId))
    .innerJoin(schoolDomains, and(eq(schoolDomains.schoolId, advisorAccounts.schoolId), eq(schoolDomains.domain, user.school.toLowerCase())))
    .where(and(eq(advisorAccounts.userId, user.id), eq(advisorAccounts.status, "approved")))
    .limit(1);
  if (!row) throw NOT_FOUND();
  if (!fullAccessFor(user.email)) throw NOT_FOUND();
  return { userId: user.id, displayName: row.displayName, school: { id: row.id, name: row.name }, fullAccess: true };
}

async function advisorContext(user: User): Promise<{ advisor: ApprovedAdvisor; client: AdvisorDb }> {
  const client = advisorReadonlyDb();
  return { advisor: await requireToolAdvisor(user, client), client };
}

async function requireToolStudent(client: AdvisorDb, advisor: ApprovedAdvisor, studentId: string): Promise<{ email: string }> {
  const [row] = await client
    .select({ email: users.email })
    .from(users)
    .where(and(eq(users.id, studentId), fullAccessStudent(advisor.school.id)))
    .limit(1);
  if (!row) throw NOT_FOUND();
  return row;
}

/** A studentId call: one view-log row every time, on the writer database, with no dedupe. */
async function logStudentFields(advisor: ApprovedAdvisor, studentId: string, fields: readonly string[]): Promise<void> {
  const literal = fieldsLiteral(fields);
  await db.execute(sql`
    insert into ${advisorViewLog} (advisor_user_id, advisor_name, student_user_id, school_id, fields)
    values (
      ${advisor.userId}::uuid,
      ${advisor.displayName},
      ${studentId}::uuid,
      ${advisor.school.id}::uuid,
      ${literal}::text[]
    )
  `);
}

/**
 * Several students: one row per advisor, student, and fields in 24 hours.
 * fields is part of the key, so a ["list"] row does not hide ["coops","ratings"].
 * listStudents keeps using logListViews so the P5 list key stays ["list"].
 */
async function logDedupedFields(advisor: ApprovedAdvisor, studentIds: readonly string[], fields: readonly string[]): Promise<void> {
  if (studentIds.length === 0) return;
  const ids = sql.join(studentIds.map((id) => sql`${id}::uuid`), sql`, `);
  const literal = fieldsLiteral(fields);
  await db.execute(sql`
    insert into ${advisorViewLog} (advisor_user_id, advisor_name, student_user_id, school_id, fields)
    select ${advisor.userId}::uuid, ${advisor.displayName}, listed.id, ${advisor.school.id}::uuid, ${literal}::text[]
    from unnest(array[${ids}]) as listed(id)
    where not exists (
      select 1 from ${advisorViewLog} seen
      where seen.advisor_user_id = ${advisor.userId}::uuid
        and seen.student_user_id = listed.id
        and seen.fields = ${literal}::text[]
        and seen.viewed_at > now() - interval '24 hours'
    )
  `);
}

async function schoolStudents(client: AdvisorDb, advisor: ApprovedAdvisor, filters: CohortFilters): Promise<{ id: string; email: string }[]> {
  const majorName = filters.majorId ? await approvedMajorName(client, filters.majorId) : null;
  if (filters.majorId && !majorName) return [];
  const where: SQL[] = [mustSql(fullAccessStudent(advisor.school.id))];
  if (filters.year != null) where.push(eq(users.year, filters.year));
  if (majorName) where.push(eq(users.major, majorName));
  const [people, roster] = await Promise.all([
    client.select({ id: users.id, email: users.email }).from(users).where(and(...where)).orderBy(asc(users.email), asc(users.id)),
    filters.caseload ? schoolRoster(client, advisor.school.id) : Promise.resolve(null),
  ]);
  return filters.caseload ? people.filter((person) => onSchoolRoster(person.email, roster)) : people;
}

function presentProjects(rows: readonly ProjectSummary[]): ProjectSummary[] {
  return rows.slice(0, TOOL_ROW_CAP).map((project) => ({
    ...project,
    title: wrapAsData("project_title", project.title),
    resumeBullets: project.resumeBullets?.map((bullet) => wrapAsData("resume_bullet", bullet)) ?? null,
  }));
}

export async function listStudents(user: User, input: unknown) {
  const { advisor, client } = await advisorContext(user);
  const parsed = listStudentsInput.parse(input);
  const people = await schoolStudents(client, advisor, parsed);
  const roster = await schoolRoster(client, advisor.school.id);
  const marked = people.map((person) => ({
    id: person.id,
    email: person.email,
    onCaseload: onSchoolRoster(person.email, roster),
  }));
  const page = parsed.page ?? 1;
  const start = (page - 1) * TOOL_ROW_CAP;
  const students = marked.slice(start, start + TOOL_ROW_CAP);
  await logListViews(advisor, students.map((person) => person.id));
  return { students, page, hasNext: marked.length > start + TOOL_ROW_CAP, caseloadAvailable: roster !== null };
}

export async function getStudent(user: User, input: unknown) {
  const { advisor, client } = await advisorContext(user);
  const parsed = getStudentInput.parse(input);
  const { email } = await requireToolStudent(client, advisor, parsed.studentId);
  await logStudentFields(advisor, parsed.studentId, FULL_VIEW_FIELD_IDS);
  const [personRows, profileRows, assessmentRows, marks, coopRows] = await Promise.all([
    client
      .select({ major: users.major, majorSource: users.majorSource, customMajorText: users.customMajorText, year: users.year })
      .from(users)
      .where(eq(users.id, parsed.studentId))
      .limit(1),
    client.select({ goal: profiles.goal }).from(profiles).where(eq(profiles.userId, parsed.studentId)).limit(1),
    client
      .select({ instrument: assessments.instrument, scored: assessments.scored })
      .from(assessments)
      .where(eq(assessments.userId, parsed.studentId))
      .orderBy(desc(assessments.takenAt))
      .limit(1),
    client
      .select({ nodeId: careerAtlasMarks.nodeId })
      .from(careerAtlasMarks)
      .where(and(eq(careerAtlasMarks.userId, parsed.studentId), eq(careerAtlasMarks.mark, "pursuing")))
      .limit(1),
    client
      .select({
        employer: employers.name,
        roleTitle: rotations.roleTitle,
        roleType: rotations.roleType,
        termSeason: rotations.termSeason,
        termYear: rotations.termYear,
        rotationNumber: rotations.rotationNumber,
        wouldReturn: rotations.wouldReturn,
        enjoyment: reviewTable.enjoyment,
        learning: reviewTable.learning,
        mentorship: reviewTable.mentorship,
        clarityGained: reviewTable.clarityGained,
        freeText: reviewTable.freeText,
        shareFreeText: reviewTable.shareFreeText,
      })
      .from(rotations)
      .innerJoin(employers, eq(employers.id, rotations.employerId))
      .leftJoin(reviewTable, eq(reviewTable.rotationId, rotations.id))
      .where(eq(rotations.userId, parsed.studentId))
      .orderBy(asc(rotations.rotationNumber)),
  ]);
  const person = personRows[0];
  const latest = assessmentRows[0];
  const scores = latest?.instrument === INSTRUMENT ? scoresFromStored(latest.scored) : null;
  const goal = profileRows[0]?.goal ?? null;
  return {
    email,
    major: person ? displayMajor(person) || null : null,
    year: person?.year ?? null,
    goal: goal ? (GOAL_LABEL.get(goal) ?? null) : null,
    archetype: scores ? archetypeFor(scores) : null,
    direction: chosenDirectionView(marks[0]?.nodeId)?.title ?? null,
    coops: coopRows.map((row) => ({
      employer: row.employer,
      roleTitle: row.roleTitle,
      roleType: careerRoleLabel(row.roleType),
      term: termLabel(row.termSeason, row.termYear),
      rotationNumber: row.rotationNumber,
      wouldReturn: row.wouldReturn,
      ratings:
        row.enjoyment == null || row.learning == null || row.mentorship == null || row.clarityGained == null
          ? null
          : { enjoyment: row.enjoyment, learning: row.learning, mentorship: row.mentorship, clarityGained: row.clarityGained },
      sharedNote: row.shareFreeText && row.freeText?.trim() ? wrapAsData("shared_note", row.freeText.trim()) : null,
    })),
  };
}

export async function cohortStats(user: User, input: unknown) {
  const { advisor, client } = await advisorContext(user);
  const parsed = cohortStatsInput.parse(input);
  const facts = await loadCohortFacts(advisor, client, { majorId: parsed.majorId, year: parsed.year, caseload: parsed.caseload });
  const groups = cohortGroups(facts, parsed.measure as CohortMeasure, parsed.groupBy as CohortGroupBy);
  return {
    measure: parsed.measure,
    groupBy: parsed.groupBy,
    groups: groups.slice(0, COHORT_GROUP_CAP),
    truncated: groups.length > COHORT_GROUP_CAP,
  };
}

async function idsForTool(client: AdvisorDb, advisor: ApprovedAdvisor, parsed: { studentId?: string; majorId?: string; year?: 1 | 2 | 3 | 4 | 5; caseload?: boolean }): Promise<string[]> {
  if (parsed.studentId) {
    await requireToolStudent(client, advisor, parsed.studentId);
    return [parsed.studentId];
  }
  return (await schoolStudents(client, advisor, parsed)).map((person) => person.id);
}

export async function skillGaps(user: User, input: unknown) {
  const { advisor, client } = await advisorContext(user);
  const parsed = skillGapsInput.parse(input);
  const ids = await idsForTool(client, advisor, parsed);
  if (parsed.studentId) await logStudentFields(advisor, parsed.studentId, SKILL_FIELDS);
  const gaps = ids.length === 0 ? [] : await getSkillGapCounts(ids);
  return { gaps: gaps.slice(0, TOOL_ROW_CAP), truncated: gaps.length > TOOL_ROW_CAP };
}

export async function projects(user: User, input: unknown) {
  const { advisor, client } = await advisorContext(user);
  const parsed = projectsInput.parse(input);
  const ids = await idsForTool(client, advisor, parsed);
  if (parsed.studentId) await logStudentFields(advisor, parsed.studentId, PROJECT_FIELDS);
  const rows = ids.length === 0 ? [] : await getProjectsForUsers(ids);
  if (!parsed.studentId) await logDedupedFields(advisor, ids, PROJECT_FIELDS);
  return { projects: presentProjects(rows), truncated: rows.length > TOOL_ROW_CAP };
}

export async function reviews(user: User, input: unknown) {
  const { advisor, client } = await advisorContext(user);
  const parsed = reviewsInput.parse(input);
  if (parsed.studentId) {
    await requireToolStudent(client, advisor, parsed.studentId);
    await logStudentFields(advisor, parsed.studentId, REVIEW_FIELDS);
  }
  const where: SQL[] = [mustSql(fullAccessStudent(advisor.school.id))];
  if (parsed.studentId) where.push(eq(users.id, parsed.studentId));
  if (parsed.employerId) where.push(eq(employers.id, parsed.employerId));
  const rows = await client
    .select({
      studentId: users.id,
      email: users.email,
      employerId: employers.id,
      employer: employers.name,
      roleTitle: rotations.roleTitle,
      roleType: rotations.roleType,
      termSeason: rotations.termSeason,
      termYear: rotations.termYear,
      rotationNumber: rotations.rotationNumber,
      wouldReturn: rotations.wouldReturn,
      enjoyment: reviewTable.enjoyment,
      learning: reviewTable.learning,
      mentorship: reviewTable.mentorship,
      clarityGained: reviewTable.clarityGained,
      freeText: reviewTable.freeText,
      shareFreeText: reviewTable.shareFreeText,
    })
    .from(rotations)
    .innerJoin(users, eq(users.id, rotations.userId))
    .innerJoin(employers, eq(employers.id, rotations.employerId))
    .leftJoin(reviewTable, eq(reviewTable.rotationId, rotations.id))
    .where(and(...where))
    .orderBy(asc(users.email), asc(rotations.rotationNumber))
    .limit(TOOL_ROW_CAP + 1);
  const page = rows.slice(0, TOOL_ROW_CAP);
  if (!parsed.studentId) {
    await logDedupedFields(advisor, [...new Set(page.map((row) => row.studentId))], REVIEW_FIELDS);
  }
  return {
    reviews: page.map((row) => ({
      studentId: row.studentId,
      email: row.email,
      employerId: row.employerId,
      employer: row.employer,
      roleTitle: row.roleTitle,
      roleType: careerRoleLabel(row.roleType),
      term: termLabel(row.termSeason, row.termYear),
      rotationNumber: row.rotationNumber,
      wouldReturn: row.wouldReturn,
      ratings:
        row.enjoyment == null || row.learning == null || row.mentorship == null || row.clarityGained == null
          ? null
          : { enjoyment: row.enjoyment, learning: row.learning, mentorship: row.mentorship, clarityGained: row.clarityGained },
      sharedNote: row.shareFreeText && row.freeText?.trim() ? wrapAsData("review", row.freeText.trim()) : null,
    })),
    truncated: rows.length > TOOL_ROW_CAP,
  };
}

export async function anonymousFeedback(user: User, input: unknown) {
  const { advisor } = await advisorContext(user);
  anonymousFeedbackInput.parse(input);
  const view = await advisorCoopFeedback(advisor);
  const groups = view.groups.flatMap((group) => {
    const items = group.items
      .filter((item) => item.email == null)
      .slice(0, TOOL_ROW_CAP)
      .map((item) => ({
        id: item.id,
        category: item.category,
        body: wrapAsData("feedback", item.body),
        when: item.when,
      }));
    return items.length === 0 ? [] : [{ employerName: group.employerName, items }];
  });
  return { groups: groups.slice(0, TOOL_ROW_CAP) };
}

export function createAdvisorTools(user: User) {
  return {
    listStudents: tool({
      description: "List students at your school. Pay, unshared notes, and other schools are not included. At most 100 students per page.",
      inputSchema: listStudentsInput,
      execute: async (input) => listStudents(user, input),
    }),
    getStudent: tool({
      description: "One student at your school: profile, direction, and named co-op reviews. Pay and unshared notes are not included.",
      inputSchema: getStudentInput,
      execute: async (input) => getStudent(user, input),
    }),
    cohortStats: tool({
      description: "Counts for your school. A group of fewer than 3 students has no numbers. No student names.",
      inputSchema: cohortStatsInput,
      execute: async (input) => cohortStats(user, input),
    }),
    skillGaps: tool({
      description: "Skill gaps for students at your school. Passes only those students to the read layer. At most 100 gaps.",
      inputSchema: skillGapsInput,
      execute: async (input) => skillGaps(user, input),
    }),
    projects: tool({
      description: "Projects for students at your school. Passes only those students to the read layer. At most 100 projects. No project chat.",
      inputSchema: projectsInput,
      execute: async (input) => projects(user, input),
    }),
    reviews: tool({
      description: "Named co-op reviews at your school. Shared notes only. Pay and unshared notes are not included. At most 100 reviews.",
      inputSchema: reviewsInput,
      execute: async (input) => reviews(user, input),
    }),
    anonymousFeedback: tool({
      description: "Anonymous co-op feedback that already cleared the three-student bar. No author, student, or email.",
      inputSchema: anonymousFeedbackInput,
      execute: async (input) => anonymousFeedback(user, input),
    }),
  };
}
