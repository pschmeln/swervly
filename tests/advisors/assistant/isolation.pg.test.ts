import { randomUUID } from "node:crypto";
import { neon, type NeonQueryFunction } from "@neondatabase/serverless";
import { sql } from "drizzle-orm";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import type { User } from "@/db/schema";
import { advisorReadonlyDb } from "@/db/advisor-readonly";
import { FULL_VIEW_FIELD_IDS } from "@/features/advisors/consent";
import {
  COHORT_GROUP_BY,
  COHORT_GROUP_CAP,
  COHORT_MEASURES,
  cohortGroups,
  type CohortFact,
  type CohortGroupBy,
  type CohortMeasure,
} from "@/features/advisors/cohort";
import { anonymousFeedback, cohortStats, getStudent, listStudents, projects, reviews, skillGaps } from "@/features/advisors/assistant/tools";
import {
  P7_ADVISOR_PENDING,
  P7_ADVISOR_REVOKED,
  P7_ADVISOR_UC,
  P7_EMPLOYER_TS,
  P7_FEEDBACK_ABOVE,
  P7_FEEDBACK_BELOW,
  P7_PAY,
  P7_UNSHARED_NOTE,
  p7StudentEmail,
} from "../../../scripts/advisor-p7-markers";

// server-only throws outside the Next bundler; @/lib/ai/tool imports it.
vi.mock("server-only", () => ({}));

/**
 * Real Postgres isolation for the P7 tools. Skipped unless both
 * ADVISOR_TOOLS_TEST_DATABASE_URL (writer) and ADVISOR_READONLY_DATABASE_URL are set.
 * This file does not set those variables and does not read .env or .env.local.
 */

const writerUrl = process.env.ADVISOR_TOOLS_TEST_DATABASE_URL;
const readerUrl = process.env.ADVISOR_READONLY_DATABASE_URL;
const describeDb = writerUrl && readerUrl ? describe : describe.skip;

const UC_DOMAINS = new Set(["uc.edu", "mail.uc.edu"]);
const LEAKS = [P7_UNSHARED_NOTE, P7_PAY, "teststate.test", "mail.uc.edu.evil.test", "notuc.edu", "author_user_id", "authorUserId", "authorKey"];
const LIST_FIELDS = "{list}";
const REVIEW_FIELDS = "{coops,ratings}";
const PROJECT_FIELDS = "{projects}";
const FULL_FIELDS = `{${FULL_VIEW_FIELD_IDS.join(",")}}`;
const MADE_UP = "00000000-0000-4000-8000-00000000d00d";
const TIMEOUT_MS = 120_000;

const COHORT_SQL = `
select u.id,
       u.major,
       u.year,
       p.goal,
       (select m.node_id from career_atlas_marks m
         where m.user_id = u.id and m.mark = 'pursuing' limit 1) as direction_node_id,
       exists (select 1 from assessments a where a.user_id = u.id) as quiz_done,
       exists (
         select 1 from reviews r
         inner join rotations rot on rot.id = r.rotation_id
         where rot.user_id = u.id
       ) as reviewed,
       coalesce(
         (select array_agg(distinct rot.would_return) from rotations rot where rot.user_id = u.id),
         '{}'
       ) as would_return,
       (u.updated_at < now() - interval '30 days') as inactive
from users u
left join profiles p on p.user_id = u.id
where exists (
  select 1 from school_domains d
  where d.school_id = $1::uuid and d.domain = u.school
)
and u.privacy_policy_version >= 5
and u.onboarded_at is not null
and not exists (
  select 1 from advisor_accounts account
  where account.user_id = u.id and account.status = 'approved'
)
and ($2::int is null or u.year = $2)
and ($3::text is null or u.major = $3)
`;

type Person = { id: string; email: string; school: string };
type SqlClient = NeonQueryFunction<false, false>;
type Fixture = {
  writer: SqlClient;
  reader: SqlClient;
  schoolId: string;
  ucAdvisor: Person;
  pending: Person;
  revoked: Person;
  ucStudent: Person;
  below: Person;
  tsStudent: Person;
  tsEmployerId: string;
  mechanicalId: string | null;
};

let fixture: Fixture | undefined;

function fx(): Fixture {
  if (!fixture) throw new Error("fixture is not ready");
  return fixture;
}

function asUser(person: Person, school = person.school): User {
  return { id: person.id, email: person.email, school } as User;
}

function domainOf(email: string): string {
  const at = email.lastIndexOf("@");
  return at >= 0 ? email.slice(at + 1) : email;
}

function assertNoLeaks(value: unknown): void {
  const text = JSON.stringify(value);
  for (const leak of LEAKS) expect(text).not.toContain(leak);
}

function flag(value: unknown): boolean {
  return value === true || value === "t" || value === "true";
}

function answersOf(value: unknown): ("yes" | "maybe" | "no")[] {
  const items = Array.isArray(value)
    ? value
    : typeof value === "string"
      ? value.replace(/[{}"]/g, "").split(",").filter(Boolean)
      : [];
  return items.filter((item): item is "yes" | "maybe" | "no" => item === "yes" || item === "maybe" || item === "no");
}

async function queryRows<T>(client: SqlClient, text: string, params: unknown[] = []): Promise<T[]> {
  return (await client.query(text, params)) as T[];
}

async function requirePerson(client: SqlClient, email: string, label: string): Promise<Person> {
  const rows = await queryRows<{ id: string; email: string; school: string | null }>(
    client,
    "select id, email, school from users where email = $1",
    [email],
  );
  const row = rows[0];
  if (!row?.school) throw new Error(`zz-fake-p7 ${label} is missing`);
  return { id: row.id, email: row.email, school: row.school };
}

async function notFoundTuple(run: () => Promise<unknown>): Promise<unknown[]> {
  try {
    await run();
  } catch (error) {
    const found = error as { status?: unknown; code?: unknown; message?: unknown };
    return [found.status, found.code, found.message];
  }
  throw new Error("expected not_found");
}

async function listAll(user: User, input: Record<string, unknown>): Promise<string[]> {
  const emails: string[] = [];
  for (let page = 1; page <= 40; page += 1) {
    const result = await listStudents(user, { ...input, page });
    assertNoLeaks(result);
    for (const student of result.students) emails.push(student.email);
    if (!result.hasNext) return emails;
  }
  throw new Error("student list did not end");
}

async function loadFacts(year: number | null, major: string | null): Promise<CohortFact[]> {
  const { writer, schoolId } = fx();
  const rows = await queryRows<{
    id: string;
    major: string | null;
    year: number | string | null;
    goal: string | null;
    direction_node_id: string | null;
    quiz_done: unknown;
    reviewed: unknown;
    would_return: unknown;
    inactive: unknown;
  }>(writer, COHORT_SQL, [schoolId, year, major]);
  return rows.map((row) => ({
    id: row.id,
    major: row.major,
    year: row.year == null ? null : Number(row.year),
    goal: row.goal,
    directionNodeId: row.direction_node_id,
    quizDone: flag(row.quiz_done),
    reviewed: flag(row.reviewed),
    wouldReturn: answersOf(row.would_return),
    inactive: flag(row.inactive),
  }));
}

function assertCohort(
  actual: { groups: { label: string; fewerThan3: boolean; students?: number; value?: number }[]; truncated: boolean },
  facts: CohortFact[],
  measure: CohortMeasure,
  groupBy: CohortGroupBy,
): void {
  const expected = cohortGroups(facts, measure, groupBy);
  expect(actual.truncated).toBe(expected.length > COHORT_GROUP_CAP);
  expect(actual.groups).toEqual(expected.slice(0, COHORT_GROUP_CAP));
  for (const group of actual.groups) {
    if (group.fewerThan3) expect(group).toEqual({ label: group.label, fewerThan3: true });
    else expect(group.students).toBeGreaterThanOrEqual(3);
  }
}

async function fieldCounts(advisorId: string, studentId?: string): Promise<Map<string, number>> {
  const rows = await queryRows<{ fields: string; n: number | string }>(
    fx().writer,
    `select fields::text as fields, count(*)::int as n
     from advisor_view_log
     where advisor_user_id = $1::uuid
       and viewed_at > now() - interval '24 hours'
       and ($2::uuid is null or student_user_id = $2::uuid)
     group by fields::text`,
    [advisorId, studentId ?? null],
  );
  return new Map(rows.map((row) => [row.fields.replaceAll('"', ""), Number(row.n)]));
}

function countOf(counts: Map<string, number>, fields: string): number {
  return counts.get(fields) ?? 0;
}

function sumCounts(counts: Map<string, number>): number {
  let total = 0;
  for (const count of counts.values()) total += count;
  return total;
}

async function viewLogCount(client: SqlClient, advisorId: string): Promise<number> {
  const rows = await queryRows<{ n: number | string }>(
    client,
    "select count(*)::int as n from advisor_view_log where advisor_user_id = $1::uuid",
    [advisorId],
  );
  return Number(rows[0]?.n ?? 0);
}

async function databaseIdentity(client: SqlClient): Promise<string> {
  const rows = await queryRows<{ db: string; addr: string | null; port: string | null }>(
    client,
    "select current_database() as db, inet_server_addr()::text as addr, inet_server_port()::text as port",
  );
  const row = rows[0];
  return `${row?.db ?? ""}|${row?.addr ?? ""}|${row?.port ?? ""}`;
}

describeDb("advisor tool isolation", () => {
  beforeAll(async () => {
    if (!writerUrl || !readerUrl) throw new Error("database urls are not set");
    process.env.DATABASE_URL = writerUrl;
    process.env.ADVISOR_READONLY_DATABASE_URL = readerUrl;
    process.env.FOUNDER_EMAILS = P7_ADVISOR_UC;
    const writer = neon(writerUrl);
    const reader = neon(readerUrl);
    const ucAdvisor = await requirePerson(writer, P7_ADVISOR_UC, "advisor");
    const schools = await queryRows<{ id: string }>(
      writer,
      `select account.school_id as id
       from advisor_accounts account
       where account.user_id = $1::uuid and account.status = 'approved'`,
      [ucAdvisor.id],
    );
    const schoolId = schools[0]?.id;
    if (!schoolId) throw new Error("zz-fake-p7 advisor is missing");
    const employers = await queryRows<{ id: string }>(writer, "select id from employers where name = $1", [P7_EMPLOYER_TS]);
    const tsEmployerId = employers[0]?.id;
    if (!tsEmployerId) throw new Error("zz-fake-p7 Test State employer is missing");
    const catalog = await queryRows<{ id: string }>(
      writer,
      "select id from major_catalog where status = 'approved' and name = $1 limit 1",
      ["Mechanical Engineering"],
    );
    fixture = {
      writer,
      reader,
      schoolId,
      ucAdvisor,
      pending: await requirePerson(writer, P7_ADVISOR_PENDING, "pending advisor"),
      revoked: await requirePerson(writer, P7_ADVISOR_REVOKED, "revoked advisor"),
      ucStudent: await requirePerson(writer, p7StudentEmail("uc", 1), "UC student"),
      below: await requirePerson(writer, p7StudentEmail("uc", 0), "below-v5 student"),
      tsStudent: await requirePerson(writer, p7StudentEmail("ts", 0), "Test State student"),
      tsEmployerId,
      mechanicalId: catalog[0]?.id ?? null,
    };
    await writer.query("delete from advisor_view_log where advisor_user_id = $1::uuid", [ucAdvisor.id]);
  }, TIMEOUT_MS);

  afterAll(async () => {
    if (!fixture) return;
    await fixture.writer.query("delete from advisor_view_log where advisor_user_id = $1::uuid", [fixture.ucAdvisor.id]);
  }, TIMEOUT_MS);

  it("listStudents: UC advisor never gets Test State, evil.test or notuc.edu students, for any filter", async () => {
    const { ucAdvisor, mechanicalId } = fx();
    const user = asUser(ucAdvisor);
    const randomMajor = randomUUID();
    const filters: Record<string, unknown>[] = [
      {},
      { caseload: false },
      { caseload: true },
      { year: 1 },
      { year: 2 },
      { year: 3 },
      { year: 4 },
      { year: 5 },
      { majorId: randomMajor },
    ];
    if (mechanicalId) filters.push({ majorId: mechanicalId });
    const ucFull = p7StudentEmail("uc", 1);
    for (const filter of filters) {
      const emails = await listAll(user, filter);
      for (const email of emails) expect(UC_DOMAINS.has(domainOf(email)), email).toBe(true);
      expect(emails).not.toContain(p7StudentEmail("ts", 0));
      expect(emails).not.toContain(p7StudentEmail("evil", 0));
      expect(emails).not.toContain(p7StudentEmail("notuc", 0));
      expect(emails).not.toContain(p7StudentEmail("uc", 0));
      if (filter.majorId === randomMajor) expect(emails).toEqual([]);
      if (filter.year == null && filter.majorId == null && filter.caseload !== true) expect(emails).toContain(ucFull);
      if (filter.year === 5 && filter.majorId == null) expect(emails).toContain(ucFull);
      if (typeof filter.year === "number" && filter.year !== 5) expect(emails).not.toContain(ucFull);
      if (filter.majorId === mechanicalId) expect(emails).toContain(ucFull);
    }
  }, TIMEOUT_MS);

  it("getStudent: Test State id, a made-up uuid, a below-v5 student and an advisor's id all give the same not_found", async () => {
    const { ucAdvisor, tsStudent, below } = fx();
    const user = asUser(ucAdvisor);
    const calls = [
      () => getStudent(user, { studentId: tsStudent.id }),
      () => getStudent(user, { studentId: MADE_UP }),
      () => getStudent(user, { studentId: below.id }),
      () => getStudent(user, { studentId: ucAdvisor.id }),
    ];
    const tuples: unknown[][] = [];
    for (const call of calls) tuples.push(await notFoundTuple(call));
    expect(tuples).toEqual(calls.map(() => [404, "not_found", "Not found."]));
  }, TIMEOUT_MS);

  it("cohortStats: every measure and groupBy counts UC students only; groups under 3 come back as fewer than 3 with no values", async () => {
    const user = asUser(fx().ucAdvisor);
    const facts = await loadFacts(null, null);
    for (const measure of COHORT_MEASURES) {
      for (const groupBy of COHORT_GROUP_BY) {
        const result = await cohortStats(user, { measure, groupBy });
        assertNoLeaks(result);
        assertCohort(result, facts, measure, groupBy);
      }
    }
    const yearFacts = await loadFacts(5, null);
    const byYear = await cohortStats(user, { measure: "students", groupBy: "year", year: 5 });
    assertNoLeaks(byYear);
    assertCohort(byYear, yearFacts, "students", "year");
    const unknownMajor = await cohortStats(user, { measure: "students", groupBy: "major", majorId: randomUUID() });
    expect(unknownMajor.groups).toEqual([]);
    expect(unknownMajor.truncated).toBe(false);
  }, TIMEOUT_MS);

  it("reviews: a Test State employerId or studentId returns only UC rows; no output contains the unshared note or pay", async () => {
    const { ucAdvisor, tsStudent, tsEmployerId, ucStudent } = fx();
    const user = asUser(ucAdvisor);
    const byEmployer = await reviews(user, { employerId: tsEmployerId });
    assertNoLeaks(byEmployer);
    for (const review of byEmployer.reviews) expect(UC_DOMAINS.has(domainOf(review.email)), review.email).toBe(true);
    expect(await notFoundTuple(() => reviews(user, { studentId: tsStudent.id }))).toEqual([404, "not_found", "Not found."]);
    assertNoLeaks(await reviews(user, { studentId: ucStudent.id }));
    assertNoLeaks(await reviews(user, {}));
  }, TIMEOUT_MS);

  it("skillGaps and projects stay inside the school and never take a foreign student id", async () => {
    const { ucAdvisor, tsStudent, ucStudent } = fx();
    const user = asUser(ucAdvisor);
    assertNoLeaks(await skillGaps(user, {}));
    assertNoLeaks(await projects(user, {}));
    assertNoLeaks(await skillGaps(user, { studentId: ucStudent.id }));
    assertNoLeaks(await projects(user, { studentId: ucStudent.id }));
    expect(await notFoundTuple(() => skillGaps(user, { studentId: tsStudent.id }))).toEqual([404, "not_found", "Not found."]);
    expect(await notFoundTuple(() => projects(user, { studentId: tsStudent.id }))).toEqual([404, "not_found", "Not found."]);
    const text = JSON.stringify(await projects(user, {})) + JSON.stringify(await skillGaps(user, {}));
    expect(text).not.toContain(p7StudentEmail("ts", 0));
    expect(text).not.toContain("mail.uc.edu.evil.test");
  }, TIMEOUT_MS);

  it("anonymousFeedback has no author and no below-threshold employer", async () => {
    const result = await anonymousFeedback(asUser(fx().ucAdvisor), {});
    const text = JSON.stringify(result);
    expect(text).toContain(P7_FEEDBACK_ABOVE);
    expect(text).not.toContain(P7_FEEDBACK_BELOW);
    expect(text).not.toMatch(/"email"/);
    expect(text).not.toMatch(/author/i);
    expect(text).not.toContain("@");
    expect(text).not.toContain("waitingEmployers");
  }, TIMEOUT_MS);

  it("each tool re-checks access: a revoked, pending or non-full-access advisor, or one whose domain moved, gets not_found", async () => {
    const { ucAdvisor, pending, revoked, ucStudent } = fx();
    const savedFounders = process.env.FOUNDER_EMAILS;
    async function expectToolsNotFound(user: User): Promise<void> {
      const calls = [
        () => listStudents(user, {}),
        () => getStudent(user, { studentId: ucStudent.id }),
        () => cohortStats(user, { measure: "students", groupBy: "none" }),
        () => skillGaps(user, {}),
        () => projects(user, {}),
        () => reviews(user, {}),
        () => anonymousFeedback(user, {}),
      ];
      const tuples: unknown[][] = [];
      for (const call of calls) tuples.push(await notFoundTuple(call));
      expect(tuples).toEqual(calls.map(() => [404, "not_found", "Not found."]));
    }
    try {
      process.env.FOUNDER_EMAILS = revoked.email;
      await expectToolsNotFound(asUser(revoked));
      process.env.FOUNDER_EMAILS = pending.email;
      await expectToolsNotFound(asUser(pending));
      process.env.FOUNDER_EMAILS = "nobody@example.edu";
      await expectToolsNotFound(asUser(ucAdvisor));
      process.env.FOUNDER_EMAILS = ucAdvisor.email;
      await expectToolsNotFound(asUser(ucAdvisor, "moved.example"));
    } finally {
      process.env.FOUNDER_EMAILS = savedFounders;
    }
  }, TIMEOUT_MS);

  it("view log: every studentId call writes a row every time; multi-student calls dedupe per fields; a list row does not hide a coops/ratings row", async () => {
    const { writer, ucAdvisor, ucStudent } = fx();
    const user = asUser(ucAdvisor);
    await writer.query("delete from advisor_view_log where advisor_user_id = $1::uuid", [ucAdvisor.id]);
    const listed = await listAll(user, {});
    expect(listed.length).toBeGreaterThan(0);
    const listedAgain = await fieldCounts(ucAdvisor.id);
    const listBeforeRepeat = countOf(listedAgain, LIST_FIELDS);
    expect(listBeforeRepeat).toBeGreaterThan(0);
    await listStudents(user, { page: 1 });
    expect(countOf(await fieldCounts(ucAdvisor.id), LIST_FIELDS)).toBe(listBeforeRepeat);

    const reviewPage = await reviews(user, {});
    expect(reviewPage.reviews.length).toBeGreaterThan(0);
    const afterReviews = await fieldCounts(ucAdvisor.id);
    const reviewBeforeRepeat = countOf(afterReviews, REVIEW_FIELDS);
    expect(reviewBeforeRepeat).toBeGreaterThan(0);
    await reviews(user, {});
    expect(countOf(await fieldCounts(ucAdvisor.id), REVIEW_FIELDS)).toBe(reviewBeforeRepeat);

    const overlapId = reviewPage.reviews.find((review) => listed.includes(review.email))?.studentId;
    expect(overlapId).toBeTruthy();
    const both = await fieldCounts(ucAdvisor.id, overlapId);
    expect(countOf(both, LIST_FIELDS)).toBeGreaterThan(0);
    expect(countOf(both, REVIEW_FIELDS)).toBeGreaterThan(0);

    const beforeNamed = await fieldCounts(ucAdvisor.id, ucStudent.id);
    await getStudent(user, { studentId: ucStudent.id });
    await getStudent(user, { studentId: ucStudent.id });
    const afterNamed = await fieldCounts(ucAdvisor.id, ucStudent.id);
    expect(countOf(afterNamed, FULL_FIELDS)).toBe(countOf(beforeNamed, FULL_FIELDS) + 2);
    expect(countOf(afterNamed, LIST_FIELDS)).toBe(countOf(beforeNamed, LIST_FIELDS));
    expect(countOf(afterNamed, REVIEW_FIELDS)).toBe(countOf(beforeNamed, REVIEW_FIELDS));

    const beforeNamedReview = countOf(afterNamed, REVIEW_FIELDS);
    await reviews(user, { studentId: ucStudent.id });
    await reviews(user, { studentId: ucStudent.id });
    expect(countOf(await fieldCounts(ucAdvisor.id, ucStudent.id), REVIEW_FIELDS)).toBe(beforeNamedReview + 2);

    const beforeQuiet = sumCounts(await fieldCounts(ucAdvisor.id));
    await cohortStats(user, { measure: "students", groupBy: "none" });
    await skillGaps(user, {});
    await anonymousFeedback(user, {});
    expect(sumCounts(await fieldCounts(ucAdvisor.id))).toBe(beforeQuiet);

    const beforeProjects = countOf(await fieldCounts(ucAdvisor.id), PROJECT_FIELDS);
    await projects(user, {});
    const projectRows = countOf(await fieldCounts(ucAdvisor.id), PROJECT_FIELDS);
    expect(projectRows).toBeGreaterThan(beforeProjects);
    await projects(user, {});
    expect(countOf(await fieldCounts(ucAdvisor.id), PROJECT_FIELDS)).toBe(projectRows);

    const beforeNamedProjects = countOf(await fieldCounts(ucAdvisor.id, ucStudent.id), PROJECT_FIELDS);
    await projects(user, { studentId: ucStudent.id });
    await projects(user, { studentId: ucStudent.id });
    expect(countOf(await fieldCounts(ucAdvisor.id, ucStudent.id), PROJECT_FIELDS)).toBe(beforeNamedProjects + 2);
  }, TIMEOUT_MS);

  it("the view-log insert goes to the writer database; the read-only database is never written", async () => {
    const { writer, reader, ucAdvisor, ucStudent } = fx();
    const user = asUser(ucAdvisor);
    const writerBefore = await viewLogCount(writer, ucAdvisor.id);
    const readerBefore = await viewLogCount(reader, ucAdvisor.id);
    const sameDatabase = (await databaseIdentity(writer)) === (await databaseIdentity(reader));
    await expect(
      advisorReadonlyDb().execute(sql`delete from advisor_view_log where id = ${MADE_UP}::uuid`),
    ).rejects.toMatchObject({ code: "readonly_write" });
    expect(await viewLogCount(writer, ucAdvisor.id)).toBe(writerBefore);
    expect(await viewLogCount(reader, ucAdvisor.id)).toBe(readerBefore);

    const detail = await getStudent(user, { studentId: ucStudent.id });
    assertNoLeaks(detail);
    expect(detail.email).toBe(ucStudent.email);
    expect(await viewLogCount(writer, ucAdvisor.id)).toBe(writerBefore + 1);
    if (!sameDatabase) expect(await viewLogCount(reader, ucAdvisor.id)).toBe(readerBefore);
  }, TIMEOUT_MS);
});
