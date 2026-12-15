import { and, eq, sql, type SQL } from "drizzle-orm";
import type { AdvisorDb } from "@/db/advisor-readonly";
import {
  advisorRoster,
  assessments,
  careerAtlasMarks,
  majorCatalog,
  profiles,
  reviews,
  rotations,
  users,
} from "@/db/schema";
import { chosenDirectionView } from "@/features/direction/chosen";
import { GOAL_OPTIONS } from "@/features/profile/components/options";
import { emailHashSecret, emailHmac } from "@/lib/email-hash";
import { fullAccessStudent } from "./access";
import type { ApprovedAdvisor } from "./server";

/**
 * Cohort counts for the P7 advisor tools. A group of fewer than 3 students is
 * `{ label, fewerThan3: true }` with no counts. The school always comes from the advisor.
 * This file does not change the P6 stats page.
 */

export const COHORT_MEASURES = ["students", "quiz_done", "with_review", "would_return_yes", "inactive_30d"] as const;
export const COHORT_GROUP_BY = ["none", "major", "year", "goal", "direction", "would_return"] as const;
export const COHORT_GROUP_CAP = 100;

export type CohortMeasure = (typeof COHORT_MEASURES)[number];
export type CohortGroupBy = (typeof COHORT_GROUP_BY)[number];

export type CohortFact = {
  id: string;
  major: string | null;
  year: number | null;
  goal: string | null;
  directionNodeId: string | null;
  quizDone: boolean;
  reviewed: boolean;
  wouldReturn: readonly ("yes" | "maybe" | "no")[];
  inactive: boolean;
};

export type CohortGroup =
  | { label: string; fewerThan3: true }
  | { label: string; fewerThan3: false; students: number; value: number };

export type CohortFilters = {
  majorId?: string;
  year?: 1 | 2 | 3 | 4 | 5;
  caseload?: boolean;
};

const GOAL_LABEL = new Map<string, string>(GOAL_OPTIONS.map((option) => [option.value, option.label]));
const RETURN_LABEL: Record<"yes" | "maybe" | "no", string> = { yes: "Yes", maybe: "Maybe", no: "No" };
const RETURN_ANSWERS = new Set(["yes", "maybe", "no"]);

function mustSql(value: SQL | undefined): SQL {
  if (!value) throw new Error("missing query");
  return value;
}

function flag(value: unknown): boolean {
  return value === true || value === "t" || value === "true";
}

function asYear(value: unknown): number | null {
  if (typeof value === "number" && Number.isFinite(value)) return value;
  if (typeof value === "string" && value.trim() !== "") {
    const year = Number(value);
    if (Number.isFinite(year)) return year;
  }
  return null;
}

function answersOf(value: unknown): ("yes" | "maybe" | "no")[] {
  const items = Array.isArray(value)
    ? value
    : typeof value === "string"
      ? value.replace(/[{}"]/g, "").split(",").filter(Boolean)
      : [];
  return items.filter((item): item is "yes" | "maybe" | "no" => RETURN_ANSWERS.has(item));
}

function labelsFor(fact: CohortFact, groupBy: CohortGroupBy): string[] {
  if (groupBy === "none") return ["All"];
  if (groupBy === "major") return [fact.major?.trim() ? fact.major : "Undecided"];
  if (groupBy === "year") return [fact.year == null ? "Unknown" : String(fact.year)];
  if (groupBy === "goal") return [fact.goal ? (GOAL_LABEL.get(fact.goal) ?? "Other") : "None"];
  if (groupBy === "direction") return [chosenDirectionView(fact.directionNodeId)?.title ?? "None"];
  if (fact.wouldReturn.length === 0) return ["None"];
  return fact.wouldReturn.map((answer) => RETURN_LABEL[answer]);
}

function measureValue(facts: readonly CohortFact[], measure: CohortMeasure): number {
  if (measure === "students") return facts.length;
  if (measure === "quiz_done") return facts.filter((fact) => fact.quizDone).length;
  if (measure === "with_review") return facts.filter((fact) => fact.reviewed).length;
  if (measure === "would_return_yes") return facts.filter((fact) => fact.wouldReturn.includes("yes")).length;
  return facts.filter((fact) => fact.inactive).length;
}

/** Pure. Groups under 3 students keep the label and carry no counts. A group of 3 is shown. */
export function cohortGroups(facts: readonly CohortFact[], measure: CohortMeasure, groupBy: CohortGroupBy): CohortGroup[] {
  const buckets = new Map<string, CohortFact[]>();
  for (const fact of facts) {
    for (const label of labelsFor(fact, groupBy)) {
      const members = buckets.get(label);
      if (members) members.push(fact);
      else buckets.set(label, [fact]);
    }
  }
  return [...buckets.entries()]
    .sort((left, right) => right[1].length - left[1].length || left[0].localeCompare(right[0]))
    .map(([label, members]) =>
      members.length < 3
        ? { label, fewerThan3: true as const }
        : { label, fewerThan3: false as const, students: members.length, value: measureValue(members, measure) },
    );
}

export async function approvedMajorName(client: AdvisorDb, majorId: string): Promise<string | null> {
  const [row] = await client
    .select({ name: majorCatalog.name })
    .from(majorCatalog)
    .where(and(eq(majorCatalog.id, majorId), eq(majorCatalog.status, "approved")))
    .limit(1);
  return row?.name ?? null;
}

/** Roster hashes for one school. Null when the roster secret is not set. */
export async function schoolRoster(client: AdvisorDb, schoolId: string): Promise<{ secret: string; hashes: Set<string> } | null> {
  const secret = emailHashSecret();
  if (!secret) return null;
  const rows = await client.select({ emailHmac: advisorRoster.emailHmac }).from(advisorRoster).where(eq(advisorRoster.schoolId, schoolId));
  return { secret, hashes: new Set(rows.map((row) => row.emailHmac)) };
}

export function onSchoolRoster(email: string, roster: { secret: string; hashes: Set<string> } | null): boolean {
  return roster !== null && roster.hashes.has(emailHmac(email, roster.secret));
}

/** Full-access students at the advisor's school. Email is used for the caseload filter and then dropped. */
export async function loadCohortFacts(advisor: ApprovedAdvisor, client: AdvisorDb, filters: CohortFilters = {}): Promise<CohortFact[]> {
  const majorName = filters.majorId ? await approvedMajorName(client, filters.majorId) : null;
  if (filters.majorId && !majorName) return [];
  const where: SQL[] = [mustSql(fullAccessStudent(advisor.school.id))];
  if (filters.year != null) where.push(eq(users.year, filters.year));
  if (majorName) where.push(eq(users.major, majorName));
  const rows = await client
    .select({
      id: users.id,
      email: users.email,
      major: users.major,
      year: users.year,
      goal: profiles.goal,
      directionNodeId: sql<string | null>`(select ${careerAtlasMarks.nodeId} from ${careerAtlasMarks} where ${careerAtlasMarks.userId} = ${users.id} and ${careerAtlasMarks.mark} = 'pursuing' limit 1)`,
      quizDone: sql<boolean>`exists (select 1 from ${assessments} where ${assessments.userId} = ${users.id})`,
      reviewed: sql<boolean>`exists (select 1 from ${reviews} inner join ${rotations} on ${rotations.id} = ${reviews.rotationId} where ${rotations.userId} = ${users.id})`,
      wouldReturn: sql<string[]>`coalesce((select array_agg(distinct ${rotations.wouldReturn}) from ${rotations} where ${rotations.userId} = ${users.id}), '{}')`,
      inactive: sql<boolean>`${users.updatedAt} < now() - interval '30 days'`,
    })
    .from(users)
    .leftJoin(profiles, eq(profiles.userId, users.id))
    .where(and(...where));
  const roster = filters.caseload ? await schoolRoster(client, advisor.school.id) : null;
  const seen = new Set<string>();
  const facts: CohortFact[] = [];
  for (const row of rows) {
    if (seen.has(row.id)) continue;
    if (filters.caseload && !onSchoolRoster(row.email, roster)) continue;
    seen.add(row.id);
    facts.push({
      id: row.id,
      major: row.major,
      year: asYear(row.year),
      goal: row.goal,
      directionNodeId: row.directionNodeId,
      quizDone: flag(row.quizDone),
      reviewed: flag(row.reviewed),
      wouldReturn: answersOf(row.wouldReturn),
      inactive: flag(row.inactive),
    });
  }
  return facts;
}
