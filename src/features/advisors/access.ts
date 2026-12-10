import { and, asc, desc, eq, gte, isNull, sql } from "drizzle-orm";
import { INSTRUMENT } from "@/content/mini-ipip";
import { db } from "@/db";
import {
  advisorAccounts,
  advisorGrants,
  advisorRoster,
  advisorViewLog,
  assessments,
  careerAtlasMarks,
  employers,
  profiles,
  reviews,
  rotations,
  schoolDomains,
  schools,
  users,
  type User,
} from "@/db/schema";
import {
  getProjectChat,
  getProjectsForUsers,
  getStudentSkills,
  type ProjectChatMessage,
  type ProjectSummary,
  type StudentSkills,
} from "@/features/action/read";
import { chosenDirectionView } from "@/features/direction/chosen";
import { displayMajor } from "@/features/majors/selection";
import { archetypeFor, type ArchetypeCard } from "@/features/profile/archetype";
import { GOAL_OPTIONS } from "@/features/profile/components/options";
import { scoresFromStored } from "@/features/profile/scoring";
import { careerRoleLabel } from "@/features/direction/career-roles";
import { ApiError } from "@/lib/api";
import { emailHashSecret, emailHmac } from "@/lib/email-hash";
import { ADVISOR_CONSENT_VERSION, ADVISOR_FIELD_IDS, FULL_VIEW_FIELD_IDS, LIST_FIELD, type ViewLogFieldId } from "./consent";
import { FULL_ACCESS_MIN_POLICY } from "./full-access";
import type { ApprovedAdvisor, SchoolRef } from "./server";

/**
 * Advisor access to one student (item 15, PR 6.3, D9).
 *
 * An advisor sees a student only when ALL hold, checked on every request:
 * - the advisor passed requireApprovedAdvisor (approved, sign-in domain still the school's);
 * - the student has an active grant for THAT school: not revoked, under the current consent version;
 * - the student's email hash is on that school's roster.
 * Anything else is "not found", the same answer as an id that doesn't exist, so an advisor never
 * learns whether an email or id belongs to a student who didn't opt in.
 *
 * Every detail view writes a row to advisor_view_log, which the student reads in Settings.
 *
 * Full access (P5, behind ADVISOR_FULL_ACCESS) replaces the grant and roster checks for advisors
 * who have it. A student is visible when ALL hold:
 * - the advisor passed requireApprovedAdvisor and has fullAccess;
 * - the student's users.school (the domain of the verified email they signed up with, written
 *   once in ensureUser) EXACTLY equals one of the advisor's school's school_domains: no suffix
 *   match, so "mail.uc.edu" needs its own row;
 * - the student agreed to privacy version FULL_ACCESS_MIN_POLICY or later;
 * - the student isn't an advisor account.
 * A student below that version who still has an old opt-in grant gets the old limited view.
 * Anonymous co-op feedback and service feedback are never read here.
 */

const NOT_FOUND = () => new ApiError(404, "not_found", "Not found.");

/** SQL for "this grant counts right now". Used by every access path, including roster stats. */
export function activeGrant(schoolId: string) {
  return and(
    eq(advisorGrants.schoolId, schoolId),
    isNull(advisorGrants.revokedAt),
    eq(advisorGrants.consentVersion, ADVISOR_CONSENT_VERSION),
  );
}

// ---- Student side ---------------------------------------------------------------------------------

export type ViewLogEntry = { advisorName: string; schoolName: string; viewedAt: Date; fields: string[] };

export type StudentAdvisorState = {
  /** The school the student's sign-in email belongs to, or null (then there is nothing to share with). */
  school: SchoolRef | null;
  status: "sharing" | "stopped" | "outdated" | "never";
  advisorNames: string[];
  onRoster: boolean;
  log: ViewLogEntry[];
};

async function schoolForUser(user: User): Promise<SchoolRef | null> {
  if (!user.school) return null;
  const [row] = await db
    .select({ id: schools.id, name: schools.name })
    .from(schoolDomains)
    .innerJoin(schools, eq(schools.id, schoolDomains.schoolId))
    .where(eq(schoolDomains.domain, user.school.toLowerCase()))
    .limit(1);
  return row ?? null;
}

export function grantStatus(grant: { revokedAt: Date | null; consentVersion: number } | undefined): StudentAdvisorState["status"] {
  if (!grant) return "never";
  if (grant.revokedAt) return "stopped";
  return grant.consentVersion === ADVISOR_CONSENT_VERSION ? "sharing" : "outdated";
}

/** What Settings shows the student: their school, whether they share, who can look, and every view. */
export async function studentAdvisorState(user: User): Promise<StudentAdvisorState> {
  const [school, log] = await Promise.all([schoolForUser(user), studentViewLog(user.id)]);
  if (!school) return { school: null, status: "never", advisorNames: [], onRoster: false, log };
  const secret = emailHashSecret();
  const [grants, advisors, roster] = await Promise.all([
    db
      .select({ revokedAt: advisorGrants.revokedAt, consentVersion: advisorGrants.consentVersion })
      .from(advisorGrants)
      .where(and(eq(advisorGrants.studentUserId, user.id), eq(advisorGrants.schoolId, school.id)))
      .limit(1),
    db
      .select({ name: advisorAccounts.displayName })
      .from(advisorAccounts)
      .where(and(eq(advisorAccounts.schoolId, school.id), eq(advisorAccounts.status, "approved")))
      .orderBy(asc(advisorAccounts.displayName)),
    secret
      ? db
          .select({ one: sql<number>`1` })
          .from(advisorRoster)
          .where(and(eq(advisorRoster.schoolId, school.id), eq(advisorRoster.emailHmac, emailHmac(user.email, secret))))
          .limit(1)
      : Promise.resolve([]),
  ]);
  return { school, status: grantStatus(grants[0]), advisorNames: advisors.map((row) => row.name), onRoster: roster.length > 0, log };
}

export async function studentViewLog(userId: string): Promise<ViewLogEntry[]> {
  return db
    .select({ advisorName: advisorViewLog.advisorName, schoolName: schools.name, viewedAt: advisorViewLog.viewedAt, fields: advisorViewLog.fields })
    .from(advisorViewLog)
    .innerJoin(schools, eq(schools.id, advisorViewLog.schoolId))
    .where(eq(advisorViewLog.studentUserId, userId))
    .orderBy(desc(advisorViewLog.viewedAt))
    .limit(200);
}

/**
 * Turn sharing on or off for the student's own school. The school must be the one their sign-in
 * email belongs to; the body can't name another. Off takes effect on the advisor's next request.
 */
export async function setAdvisorGrant(user: User, input: { schoolId: string; share: boolean; version?: number }): Promise<{ status: StudentAdvisorState["status"] }> {
  const school = await schoolForUser(user);
  if (!school || school.id !== input.schoolId) throw NOT_FOUND();
  if (input.share) {
    if (input.version !== ADVISOR_CONSENT_VERSION) {
      throw new ApiError(409, "consent_changed", "What advisors can see has changed. Reload the page and read it again.");
    }
    await db
      .insert(advisorGrants)
      .values({ studentUserId: user.id, schoolId: school.id, consentVersion: ADVISOR_CONSENT_VERSION })
      .onConflictDoUpdate({
        target: [advisorGrants.studentUserId, advisorGrants.schoolId],
        set: { consentVersion: ADVISOR_CONSENT_VERSION, grantedAt: sql`now()`, revokedAt: null },
      });
    return { status: "sharing" };
  }
  await db
    .update(advisorGrants)
    .set({ revokedAt: sql`now()` })
    .where(and(eq(advisorGrants.studentUserId, user.id), eq(advisorGrants.schoolId, school.id), isNull(advisorGrants.revokedAt)));
  return { status: "stopped" };
}

/**
 * True when the student still shares under the old opt-in (a grant that counts right now, for any
 * school). The agree screen then offers "Stop sharing with advisors" (P3, M6): v4 promised students
 * could stop at any time, and someone who declines v5 can't reach Settings.
 */
export async function hasLiveAdvisorGrant(userId: string): Promise<boolean> {
  const rows = await db
    .select({ one: sql<number>`1` })
    .from(advisorGrants)
    .where(and(eq(advisorGrants.studentUserId, userId), isNull(advisorGrants.revokedAt), eq(advisorGrants.consentVersion, ADVISOR_CONSENT_VERSION)))
    .limit(1);
  return rows.length > 0;
}

/** Stops every grant the signed-in student still has, at every school. Takes effect on the advisor's next request. */
export async function stopAllAdvisorSharing(userId: string): Promise<void> {
  await db
    .update(advisorGrants)
    .set({ revokedAt: sql`now()` })
    .where(and(eq(advisorGrants.studentUserId, userId), isNull(advisorGrants.revokedAt)));
}

// ---- Advisor side ---------------------------------------------------------------------------------

export type SharedStudent = { id: string; email: string };

/** Roster students who share with this school right now. Email only: the advisor already listed it. */
export async function advisorStudentList(advisor: ApprovedAdvisor): Promise<SharedStudent[]> {
  const secret = emailHashSecret();
  if (!secret) return [];
  const granted = await db
    .select({ id: users.id, email: users.email })
    .from(advisorGrants)
    .innerJoin(users, eq(users.id, advisorGrants.studentUserId))
    .where(activeGrant(advisor.school.id));
  if (granted.length === 0) return [];
  const onRoster = new Set(
    (
      await db
        .select({ emailHmac: advisorRoster.emailHmac })
        .from(advisorRoster)
        .where(eq(advisorRoster.schoolId, advisor.school.id))
    ).map((row) => row.emailHmac),
  );
  return granted.filter((row) => onRoster.has(emailHmac(row.email, secret))).sort((left, right) => left.email.localeCompare(right.email));
}

/** "This user is a student at this school with full access": exact domain, policy agreed, not an advisor. */
function fullAccessStudent(schoolId: string) {
  return and(
    sql`exists (select 1 from ${schoolDomains} where ${schoolDomains.schoolId} = ${schoolId} and ${schoolDomains.domain} = ${users.school})`,
    gte(users.privacyPolicyVersion, FULL_ACCESS_MIN_POLICY),
    sql`not exists (select 1 from ${advisorAccounts} where ${advisorAccounts.userId} = ${users.id})`,
  );
}

export type AccessScope = "full" | "limited";

/** The old opt-in path: an active grant for this school and the email on its roster. */
async function requireGrantedStudent(advisor: ApprovedAdvisor, studentId: string): Promise<{ email: string }> {
  const secret = emailHashSecret();
  if (!secret) throw NOT_FOUND();
  const [granted] = await db
    .select({ email: users.email })
    .from(advisorGrants)
    .innerJoin(users, eq(users.id, advisorGrants.studentUserId))
    .where(and(eq(advisorGrants.studentUserId, studentId), activeGrant(advisor.school.id)))
    .limit(1);
  if (!granted) throw NOT_FOUND();
  const [onRoster] = await db
    .select({ one: sql<number>`1` })
    .from(advisorRoster)
    .where(and(eq(advisorRoster.schoolId, advisor.school.id), eq(advisorRoster.emailHmac, emailHmac(granted.email, secret))))
    .limit(1);
  if (!onRoster) throw NOT_FOUND();
  return granted;
}

/**
 * The access check for one student. Returns the student's email and how much the advisor may see,
 * or throws "not found". Full access first (when the advisor has it); otherwise, or when the
 * student isn't eligible for it, the old grant and roster path with the limited fields.
 */
export async function requireStudentAccess(advisor: ApprovedAdvisor, studentId: string): Promise<{ email: string; scope: AccessScope }> {
  if (advisor.fullAccess) {
    const [row] = await db
      .select({ email: users.email })
      .from(users)
      .where(and(eq(users.id, studentId), fullAccessStudent(advisor.school.id)))
      .limit(1);
    if (row) return { email: row.email, scope: "full" };
  }
  return { ...(await requireGrantedStudent(advisor, studentId)), scope: "limited" };
}

export type StudentDetail = {
  email: string;
  major: string | null;
  year: number | null;
  goal: string | null;
  archetype: ArchetypeCard | null;
  direction: string | null;
  coops: {
    employer: string;
    roleTitle: string;
    roleType: string;
    term: string;
    rotationNumber: number;
    wouldReturn: string;
    ratings: { enjoyment: number; learning: number; mentorship: number; clarityGained: number } | null;
    /** Only when the student marked the note as shared. */
    sharedNote: string | null;
  }[];
  /** Full access only (P5): everything from the Action read layer. Null in the limited view. */
  action: StudentAction | null;
};

export type ProjectWithChat = ProjectSummary & { chat: ProjectChatMessage[] };
export type StudentAction = { skills: StudentSkills; projects: ProjectWithChat[] };

const GOAL_LABEL = new Map<string, string>(GOAL_OPTIONS.map((option) => [option.value, option.label]));

/**
 * The student's own data. Limited: exactly ADVISOR_FIELDS. Full: those plus skills, projects and
 * project-helper chats through read.ts. Neither includes pay or review notes the student didn't
 * share (Peter's P5 decision), anonymous co-op feedback or service feedback.
 */
export async function loadStudentDetail(studentId: string, email: string, scope: AccessScope = "limited"): Promise<StudentDetail> {
  const [action, [people, profileRows, assessmentRows, marks, coopRows]] = await Promise.all([scope === "full" ? loadStudentAction(studentId) : Promise.resolve(null), db.batch([
    db
      .select({ major: users.major, majorSource: users.majorSource, customMajorText: users.customMajorText, year: users.year })
      .from(users)
      .where(eq(users.id, studentId))
      .limit(1),
    db.select({ goal: profiles.goal }).from(profiles).where(eq(profiles.userId, studentId)).limit(1),
    db
      .select({ instrument: assessments.instrument, scored: assessments.scored })
      .from(assessments)
      .where(eq(assessments.userId, studentId))
      .orderBy(desc(assessments.takenAt))
      .limit(1),
    db
      .select({ nodeId: careerAtlasMarks.nodeId })
      .from(careerAtlasMarks)
      .where(and(eq(careerAtlasMarks.userId, studentId), eq(careerAtlasMarks.mark, "pursuing")))
      .limit(1),
    db
      .select({
        employer: employers.name,
        roleTitle: rotations.roleTitle,
        roleType: rotations.roleType,
        termSeason: rotations.termSeason,
        termYear: rotations.termYear,
        rotationNumber: rotations.rotationNumber,
        wouldReturn: rotations.wouldReturn,
        enjoyment: reviews.enjoyment,
        learning: reviews.learning,
        mentorship: reviews.mentorship,
        clarityGained: reviews.clarityGained,
        freeText: reviews.freeText,
        shareFreeText: reviews.shareFreeText,
      })
      .from(rotations)
      .innerJoin(employers, eq(employers.id, rotations.employerId))
      .leftJoin(reviews, eq(reviews.rotationId, rotations.id))
      .where(eq(rotations.userId, studentId))
      .orderBy(asc(rotations.rotationNumber)),
  ])]);
  const person = people[0];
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
      term: `${row.termSeason[0]?.toUpperCase() ?? ""}${row.termSeason.slice(1)} ${row.termYear}`,
      rotationNumber: row.rotationNumber,
      wouldReturn: row.wouldReturn,
      ratings:
        row.enjoyment == null || row.learning == null || row.mentorship == null || row.clarityGained == null
          ? null
          : { enjoyment: row.enjoyment, learning: row.learning, mentorship: row.mentorship, clarityGained: row.clarityGained },
      sharedNote: row.shareFreeText && row.freeText?.trim() ? row.freeText.trim() : null,
    })),
    action,
  };
}

/**
 * Action data for ONE student, only through read.ts (contract 1b). getProjectChat takes no user
 * id, so it is called only with plan ids that getProjectsForUsers returned for this student.
 */
async function loadStudentAction(studentId: string): Promise<StudentAction> {
  const [skills, projects] = await Promise.all([getStudentSkills(studentId), getProjectsForUsers([studentId])]);
  const chats = await Promise.all(projects.map((project) => getProjectChat(project.planId)));
  return { skills, projects: projects.map((project, index) => ({ ...project, chat: chats[index] ?? [] })) };
}


/**
 * Check access, log the view, then load. The log row is written before any student data is read;
 * if the insert fails, the error propagates and nothing is returned. Detail views are always logged.
 */
export async function viewStudent(advisor: ApprovedAdvisor, studentId: string): Promise<StudentDetail> {
  const { email, scope } = await requireStudentAccess(advisor, studentId);
  const fields: ViewLogFieldId[] = scope === "full" ? [...FULL_VIEW_FIELD_IDS] : [...ADVISOR_FIELD_IDS];
  await db.insert(advisorViewLog).values({
    advisorUserId: advisor.userId,
    advisorName: advisor.displayName,
    studentUserId: studentId,
    schoolId: advisor.school.id,
    fields,
  });
  return loadStudentDetail(studentId, email, scope);
}

// ---- Whole-school list (full access) ---------------------------------------------------------------

export const LIST_PAGE_SIZE = 100;

export type ListedStudent = { id: string; email: string; onCaseload: boolean };
export type StudentListPage = {
  rows: ListedStudent[];
  page: number;
  hasNext: boolean;
  caseload: boolean;
  /** False when the roster secret isn't set: then "My caseload" can't be worked out. */
  caseloadAvailable: boolean;
};

/**
 * One page of the advisor's whole school, or of "My caseload" (students whose email is on this
 * school's roster). Columns: email and the caseload marker, nothing else. Advisors only with full
 * access (caller checks). Before the page is returned, each listed student gets a ["list"] row in
 * advisor_view_log, at most one per advisor and student per 24 hours, written in one statement.
 */
export async function schoolStudentPage(advisor: ApprovedAdvisor, options: { page: number; caseload: boolean }): Promise<StudentListPage> {
  if (!advisor.fullAccess) throw NOT_FOUND();
  const secret = emailHashSecret();
  const [students, roster] = await Promise.all([
    db
      .select({ id: users.id, email: users.email })
      .from(users)
      .where(fullAccessStudent(advisor.school.id))
      .orderBy(asc(users.email), asc(users.id)),
    secret
      ? db.select({ emailHmac: advisorRoster.emailHmac }).from(advisorRoster).where(eq(advisorRoster.schoolId, advisor.school.id))
      : Promise.resolve([]),
  ]);
  const onRoster = new Set(roster.map((row) => row.emailHmac));
  const marked = students.map((student) => ({
    id: student.id,
    email: student.email,
    onCaseload: secret !== null && onRoster.has(emailHmac(student.email, secret)),
  }));
  const filtered = options.caseload ? marked.filter((student) => student.onCaseload) : marked;
  const start = (options.page - 1) * LIST_PAGE_SIZE;
  const rows = filtered.slice(start, start + LIST_PAGE_SIZE);
  await logListViews(advisor, rows.map((row) => row.id));
  return { rows, page: options.page, hasNext: filtered.length > start + LIST_PAGE_SIZE, caseload: options.caseload, caseloadAvailable: secret !== null };
}

/** One insert … select … where not exists: a ["list"] row only if this advisor has none for that student in the last 24 hours. */
export async function logListViews(advisor: ApprovedAdvisor, studentIds: readonly string[]): Promise<void> {
  if (studentIds.length === 0) return;
  const ids = sql.join(studentIds.map((id) => sql`${id}::uuid`), sql`, `);
  const list = `{${LIST_FIELD.id}}`;
  await db.execute(sql`
    insert into ${advisorViewLog} (advisor_user_id, advisor_name, student_user_id, school_id, fields)
    select ${advisor.userId}::uuid, ${advisor.displayName}, listed.id, ${advisor.school.id}::uuid, ${list}::text[]
    from unnest(array[${ids}]) as listed(id)
    where not exists (
      select 1 from ${advisorViewLog} seen
      where seen.advisor_user_id = ${advisor.userId}::uuid
        and seen.student_user_id = listed.id
        and seen.fields = ${list}::text[]
        and seen.viewed_at > now() - interval '24 hours'
    )
  `);
}

/** The student's grants and the views of their details, for their account export. */
export async function exportAdvisorAccess(userId: string) {
  const [grants, views] = await Promise.all([
    db
      .select({ school: schools.name, consentVersion: advisorGrants.consentVersion, grantedAt: advisorGrants.grantedAt, revokedAt: advisorGrants.revokedAt })
      .from(advisorGrants)
      .innerJoin(schools, eq(schools.id, advisorGrants.schoolId))
      .where(eq(advisorGrants.studentUserId, userId)),
    studentViewLog(userId),
  ]);
  return { grants, views };
}
