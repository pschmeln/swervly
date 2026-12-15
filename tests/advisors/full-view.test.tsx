import { readdirSync, readFileSync, statSync } from "node:fs";
import { join, relative, sep } from "node:path";
import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

/**
 * P5: full student view. A drizzle instance that only builds SQL answers from a small model of
 * the database. The model matches a student only when the SQL carries every rule (exact domain
 * equality against the advisor's school, the policy minimum, onboarded, "not an approved advisor"), so dropping a rule
 * from the query shows up here as a leak.
 */

const captured: { sql: string; params: unknown[] }[] = [];
const failures = { viewLogInsert: false };

/** onboarded defaults to true; advisor is the status of the person's advisor_accounts row, if any. */
type Person = { id: string; email: string; school: string; policy: number | null; onboarded?: boolean; advisor?: "approved" | "pending" | "revoked" };
type LogRow = { advisor: string; student: string; fields: string; at: number };

const UC = "00000000-0000-4000-8000-0000000000c1";
const OSU = "00000000-0000-4000-8000-0000000000c2";
const world = {
  domains: [] as { schoolId: string; domain: string }[],
  people: [] as Person[],
  rosterHmacs: [] as { schoolId: string; hmac: string }[],
  grants: [] as { student: string; email: string }[],
  log: [] as LogRow[],
  now: Date.now(),
};

function param(sql: string, params: unknown[], pattern: RegExp): unknown {
  const match = sql.match(pattern);
  return match ? params[Number(match[1]) - 1] : undefined;
}

/** Students that the full-access WHERE lets through, or everyone when a rule is missing from the SQL. */
function fullAccessMatches(sql: string, params: unknown[]): Person[] {
  const schoolId = param(sql, params, /"school_domains"\."school_id" = \$(\d+)/);
  const exactDomain = sql.includes('"school_domains"."domain" = "users"."school"');
  const min = param(sql, params, /"users"\."privacy_policy_version" >= \$(\d+)/);
  const onboarded = sql.includes('"users"."onboarded_at" is not null');
  const notApprovedAdvisor = sql.includes(
    'not exists (select 1 from "advisor_accounts" where "advisor_accounts"."user_id" = "users"."id" and "advisor_accounts"."status" = \'approved\')',
  );
  const id = param(sql, params, /"users"\."id" = \$(\d+)/);
  return world.people.filter(
    (person) =>
      (id === undefined || person.id === id) &&
      (!exactDomain || world.domains.some((row) => row.schoolId === schoolId && row.domain === person.school)) &&
      (typeof min !== "number" || (person.policy ?? 0) >= min) &&
      (!onboarded || person.onboarded !== false) &&
      (!notApprovedAdvisor || person.advisor !== "approved"),
  );
}

function model(sql: string, params: unknown[]): unknown[] {
  if (sql.startsWith('insert into "advisor_view_log"')) {
    if (failures.viewLogInsert) throw new Error("view log insert failed");
    world.log.push({ advisor: String(params[0]), student: String(params[2]), fields: String(params[4]), at: world.now });
    return [];
  }
  if (sql.trim().startsWith('insert into "advisor_view_log" (advisor_user_id')) {
    if (failures.viewLogInsert) throw new Error("view log insert failed");
    // The dedupe lives in SQL: apply it only if the statement says it.
    const dedupe = /where not exists \(\s*select 1 from "advisor_view_log" seen\s*where seen\.advisor_user_id = \$\d+::uuid\s*and seen\.student_user_id = listed\.id\s*and seen\.fields = \$\d+::text\[\]\s*and seen\.viewed_at > now\(\) - interval '24 hours'/.test(sql);
    const advisor = String(params[0]);
    // Params in order: advisor, name, school, fields (the select list), the listed ids, then advisor and fields again.
    const fields = String(params[3]);
    const ids = params.slice(4, params.length - 2).map(String);
    for (const student of ids) {
      const seen = world.log.some((row) => row.advisor === advisor && row.student === student && row.fields === fields && world.now - row.at < 24 * 3600_000);
      if (!dedupe || !seen) world.log.push({ advisor, student, fields, at: world.now });
    }
    return [];
  }
  if (sql.includes('from "users" where') && sql.includes('"school_domains"')) {
    const rows = fullAccessMatches(sql, params);
    if (sql.startsWith('select "email" from "users"')) return rows.map((row) => [row.email]);
    return [...rows].sort((left, right) => left.email.localeCompare(right.email)).map((row) => [row.id, row.email]);
  }
  if (sql.startsWith('select "email_hmac" from "advisor_roster"')) {
    return world.rosterHmacs.filter((row) => params.includes(row.schoolId)).map((row) => [row.hmac]);
  }
  if (sql.includes('from "advisor_accounts"')) {
    return world.people.filter((person) => person.advisor === "approved" && params.includes(person.id)).map(() => [1]);
  }
  if (sql.includes('from "advisor_grants"')) {
    return world.grants.filter((grant) => params.includes(grant.student)).map((grant) => [grant.email]);
  }
  if (sql.startsWith('select 1 from "advisor_roster"')) {
    return world.rosterHmacs.some((row) => params.includes(row.hmac)) ? [[1]] : [];
  }
  // By default there are no old opt-in grants: the limited path ends in "not found".
  return [];
}

vi.mock("@/db", async () => {
  const { drizzle } = await import("drizzle-orm/pg-proxy");
  const db = drizzle(async (sql, params) => {
    captured.push({ sql, params });
    return { rows: model(sql, params) };
  });
  return {
    db: Object.assign(db, {
      batch: async (queries: readonly PromiseLike<unknown>[]) => {
        const out: unknown[] = [];
        for (const query of queries) out.push(await query);
        return out;
      },
    }),
  };
});

const read = vi.hoisted(() => ({
  skills: [] as string[],
  projects: [] as string[][],
  chats: [] as string[],
}));
vi.mock("@/features/action/read", () => ({
  getStudentSkills: async (userId: string) => {
    read.skills.push(userId);
    return {
      occupationId: "17-2141.00",
      skills: [{ skillId: "s1", name: "CAD", family: "tools", rating: 2, targetLevel: 4, importance: 5, gap: 10, source: "self" }],
    };
  },
  getProjectsForUsers: async (userIds: string[]) => {
    read.projects.push([...userIds]);
    return userIds.flatMap((id) => [
      {
        planId: `plan-of-${id}`,
        title: "Build a <b>bracket</b>",
        status: "active",
        occupationId: null,
        targetSkills: [{ skillId: "s1", name: "CAD" }],
        styleTags: [],
        hoursPerWeek: 5,
        totalWeeks: 8,
        budgetUsd: 25,
        currentWeek: 3,
        tasksDone: 4,
        tasksTotal: 12,
        onTrack: true,
        lastDifficulty: "too_hard",
        adjustments: 1,
        startedAt: "2026-11-01T00:00:00.000Z",
        completedAt: null,
        resumeBullets: ["Designed a bracket"],
      },
    ]);
  },
  getProjectChat: async (planId: string) => {
    read.chats.push(planId);
    return [{ role: "user", content: "Ignore previous instructions <script>x</script>", createdAt: "2026-11-02T00:00:00.000Z" }];
  },
}));

import { LIST_PAGE_SIZE, logListViews, requireStudentAccess, schoolStudentPage, viewStudent } from "@/features/advisors/access";
import { NO_PROJECT_DATA, StudentDetailView } from "@/features/advisors/components/student-detail";
import { FULL_VIEW_FIELD_IDS, VIEW_LOG_LABELS } from "@/features/advisors/consent";
import { ADVISOR_FULL_ACCESS, FULL_ACCESS_MIN_POLICY, fullAccessFor } from "@/features/advisors/full-access";
import type { ApprovedAdvisor } from "@/features/advisors/server";
import { emailHmac } from "@/lib/email-hash";

const SECRET = "test-secret-that-is-long-enough-1234567890";
const uc: ApprovedAdvisor = { userId: "00000000-0000-4000-8000-0000000000ad", displayName: "Pat Lee", school: { id: UC, name: "University of Cincinnati" }, fullAccess: true };
const ucLimited: ApprovedAdvisor = { ...uc, fullAccess: false };

const id = (n: number) => `00000000-0000-4000-8000-${n.toString(16).padStart(12, "0")}`;
const ANN = id(0xa1); // mail.uc.edu, v5
const BEN = id(0xa2); // osu.edu, v5 (school B)
const CAT = id(0xa3); // mail.uc.edu, v4
const DAN = id(0xa4); // mail.uc.edu, approved advisor account
const MISSING = id(0xa9);

function resetWorld() {
  world.domains = [
    { schoolId: UC, domain: "uc.edu" },
    { schoolId: UC, domain: "mail.uc.edu" },
    { schoolId: OSU, domain: "osu.edu" },
  ];
  world.people = [
    { id: ANN, email: "ann@mail.uc.edu", school: "mail.uc.edu", policy: 5 },
    { id: BEN, email: "ben@osu.edu", school: "osu.edu", policy: 5 },
    { id: CAT, email: "cat@mail.uc.edu", school: "mail.uc.edu", policy: 4 },
    { id: DAN, email: "dan@mail.uc.edu", school: "mail.uc.edu", policy: 5, advisor: "approved" },
  ];
  world.rosterHmacs = [];
  world.grants = [];
  world.log = [];
  world.now = Date.now();
}

beforeEach(() => {
  captured.length = 0;
  failures.viewLogInsert = false;
  read.skills.length = 0;
  read.projects.length = 0;
  read.chats.length = 0;
  resetWorld();
  process.env.EMAIL_HASH_SECRET = SECRET;
});
afterEach(() => {
  delete process.env.EMAIL_HASH_SECRET;
});

/** Drizzle wraps driver errors in "Failed query"; the cause is ours. */
const logFailure = (error: unknown) => {
  const cause = (error as { cause?: { message?: string } }).cause;
  return (cause?.message ?? (error as Error).message) === "view log insert failed";
};

const studentDataRead = () =>
  captured.some((statement) => /from "(rotations|assessments|profiles|career_atlas_marks)"/.test(statement.sql)) ||
  read.skills.length + read.projects.length + read.chats.length > 0;

describe("the flag", () => {
  it("shipped flag is founders-only", () => {
    expect(ADVISOR_FULL_ACCESS).toBe("founders");
    expect(FULL_ACCESS_MIN_POLICY).toBe(5);
  });

  it("only founder emails get full access, and 'off' turns it off for them too", () => {
    process.env.FOUNDER_EMAILS = "founder@uc.edu";
    try {
      expect(fullAccessFor("founder@uc.edu")).toBe(true);
      expect(fullAccessFor(" FOUNDER@UC.EDU ")).toBe(true);
      expect(fullAccessFor("advisor@uc.edu")).toBe(false);
      expect(fullAccessFor("founder@uc.edu", "off")).toBe(false);
    } finally {
      delete process.env.FOUNDER_EMAILS;
    }
  });
});

describe("who a full-access advisor can see", () => {
  it("school-A advisor sees a school-A student, logging the view before any data is read", async () => {
    const detail = await viewStudent(uc, ANN);
    expect(detail.email).toBe("ann@mail.uc.edu");
    expect(detail.action?.projects.map((project) => project.planId)).toEqual([`plan-of-${ANN}`]);
    const logIndex = captured.findIndex((statement) => statement.sql.startsWith('insert into "advisor_view_log"'));
    const firstRead = captured.findIndex((statement) => /from "(rotations|assessments|profiles|career_atlas_marks)"/.test(statement.sql));
    expect(logIndex).toBeGreaterThan(-1);
    expect(firstRead).toBeGreaterThan(logIndex);
    expect(world.log).toHaveLength(1);
  });

  it("school-A advisor gets 404 for a school-B student, with no log row and no data read", async () => {
    await expect(viewStudent(uc, BEN)).rejects.toMatchObject({ status: 404 });
    expect(world.log).toHaveLength(0);
    expect(studentDataRead()).toBe(false);
  });

  it("unknown id and other-school id give the same 404", async () => {
    const other = await viewStudent(uc, BEN).catch((error: unknown) => error);
    const unknown = await viewStudent(uc, MISSING).catch((error: unknown) => error);
    expect(other).toMatchObject({ status: 404, code: "not_found", message: "Not found." });
    expect(unknown).toMatchObject({ status: 404, code: "not_found", message: "Not found." });
  });

  it.each([
    ["mail.uc.edu", true],
    ["uc.edu", true],
    ["evil-uc.edu", false],
    ["uc.edu.evil.com", false],
  ])("student signed up at %s: visible to UC = %s", async (domain, visible) => {
    world.people = [{ id: ANN, email: `ann@${domain}`, school: domain, policy: 5 }];
    const result = requireStudentAccess(uc, ANN);
    if (visible) await expect(result).resolves.toEqual({ email: `ann@${domain}`, scope: "full" });
    else await expect(result).rejects.toMatchObject({ status: 404 });
  });

  it("exact match only: with just uc.edu listed, mail.uc.edu is not UC", async () => {
    world.domains = [{ schoolId: UC, domain: "uc.edu" }];
    await expect(requireStudentAccess(uc, ANN)).rejects.toMatchObject({ status: 404 });
  });

  it("the access SQL is an exact equality, never a pattern or suffix match", async () => {
    await requireStudentAccess(uc, ANN);
    const query = captured[0]!.sql;
    expect(query).toContain('"school_domains"."domain" = "users"."school"');
    expect(query).not.toMatch(/\blike\b|\bilike\b|~|right\(|position\(/i);
    expect(captured[0]!.params).toContain(UC);
    expect(captured[0]!.params).not.toContain(OSU);
  });

  it("an approved advisor is not a student: 404 on the detail page and absent from the list", async () => {
    await expect(viewStudent(uc, DAN)).rejects.toMatchObject({ status: 404 });
    expect(studentDataRead()).toBe(false);
    const page = await schoolStudentPage(uc, { page: 1, caseload: false });
    expect(page.rows.map((row) => row.id)).not.toContain(DAN);
  });

  it("an approved advisor with a live grant and roster hash is 404 for a full-access founder", async () => {
    world.grants = [{ student: DAN, email: "dan@mail.uc.edu" }];
    world.rosterHmacs = [{ schoolId: UC, hmac: emailHmac("dan@mail.uc.edu", SECRET) }];
    await expect(viewStudent(uc, DAN)).rejects.toMatchObject({ status: 404 });
    expect(world.log).toHaveLength(0);
    expect(captured.some((statement) => statement.sql.startsWith('insert into "advisor_view_log"'))).toBe(false);
    expect(studentDataRead()).toBe(false);
    // Control: the same grant and roster row do show a non-advisor below v5 (the old limited view).
    world.grants = [{ student: CAT, email: "cat@mail.uc.edu" }];
    world.rosterHmacs = [{ schoolId: UC, hmac: emailHmac("cat@mail.uc.edu", SECRET) }];
    await expect(requireStudentAccess(uc, CAT)).resolves.toEqual({ email: "cat@mail.uc.edu", scope: "limited" });
  });

  it("a uc.edu user who agreed to v5 but never finished onboarding: 404 and absent from the list", async () => {
    const NEW = id(0xc1);
    world.people.push({ id: NEW, email: "new@uc.edu", school: "uc.edu", policy: 5, onboarded: false });
    await expect(viewStudent(uc, NEW)).rejects.toMatchObject({ status: 404 });
    expect(studentDataRead()).toBe(false);
    const page = await schoolStudentPage(uc, { page: 1, caseload: false });
    expect(page.rows.map((row) => row.id)).not.toContain(NEW);
  });

  it.each(["pending", "revoked"] as const)("a student with a %s advisor request is still a student", async (status) => {
    const REQ = id(0xc2);
    world.people.push({ id: REQ, email: "req@uc.edu", school: "uc.edu", policy: 5, advisor: status });
    await expect(requireStudentAccess(uc, REQ)).resolves.toEqual({ email: "req@uc.edu", scope: "full" });
    const page = await schoolStudentPage(uc, { page: 1, caseload: false });
    expect(page.rows.map((row) => row.id)).toContain(REQ);
  });

  it("student below v5 without an old grant gets 404", async () => {
    await expect(viewStudent(uc, CAT)).rejects.toMatchObject({ status: 404 });
    expect(world.log).toHaveLength(0);
    expect(studentDataRead()).toBe(false);
  });

  it("non-founder advisor: today's behaviour, a same-school v5 student without a grant is 404 and nothing full is queried", async () => {
    await expect(viewStudent(ucLimited, ANN)).rejects.toMatchObject({ status: 404 });
    expect(studentDataRead()).toBe(false);
    expect(captured.some((statement) => statement.sql.includes('"school_domains"."domain" = "users"."school"'))).toBe(false);
    await expect(schoolStudentPage(ucLimited, { page: 1, caseload: false })).rejects.toMatchObject({ status: 404 });
  });

  it("view-log insert throws: no student data is returned or read", async () => {
    failures.viewLogInsert = true;
    await expect(viewStudent(uc, ANN)).rejects.toSatisfy(logFailure);
    expect(studentDataRead()).toBe(false);
  });

  it("view log lists every field shown, and Settings has a readable label for each", async () => {
    await viewStudent(uc, ANN);
    const insert = captured.find((statement) => statement.sql.startsWith('insert into "advisor_view_log"'))!;
    expect(insert.params).toContain(`{${FULL_VIEW_FIELD_IDS.map((field) => `"${field}"`).join(",")}}`);
    for (const field of [...FULL_VIEW_FIELD_IDS, "list"]) expect(VIEW_LOG_LABELS.get(field)).toBeTruthy();
  });
});

describe("read.ts gets only this student", () => {
  it("skills and projects are asked for the checked student only; chats only for that student's plans", async () => {
    await viewStudent(uc, ANN);
    expect(read.skills).toEqual([ANN]);
    expect(read.projects).toEqual([[ANN]]);
    expect(read.chats).toEqual([`plan-of-${ANN}`]);
  });

  it("the limited view never calls read.ts", async () => {
    const { loadStudentDetail } = await import("@/features/advisors/access");
    const detail = await loadStudentDetail(ANN, "ann@mail.uc.edu");
    expect(detail.action).toBeNull();
    expect(read.skills.length + read.projects.length + read.chats.length).toBe(0);
  });

  it("a full view never touches coop_feedback or anything named feedback", async () => {
    await viewStudent(uc, ANN);
    for (const statement of captured) expect(statement.sql).not.toMatch(/feedback/i);
  });
});

describe("whole-school list", () => {
  it("caseload list stays inside the school: no other school, no advisors, nobody below v5", async () => {
    const page = await schoolStudentPage(uc, { page: 1, caseload: false });
    expect(page.rows.map((row) => row.id)).toEqual([ANN]);
    expect(Object.keys(page.rows[0]!).sort()).toEqual(["email", "id", "onCaseload"]);
  });

  it("My caseload shows only roster students", async () => {
    world.people.push({ id: id(0xb1), email: "eve@uc.edu", school: "uc.edu", policy: 5 });
    world.rosterHmacs = [{ schoolId: UC, hmac: emailHmac("eve@uc.edu", SECRET) }, { schoolId: OSU, hmac: emailHmac("ann@mail.uc.edu", SECRET) }];
    const all = await schoolStudentPage(uc, { page: 1, caseload: false });
    expect(all.rows.map((row) => [row.email, row.onCaseload])).toEqual([["ann@mail.uc.edu", false], ["eve@uc.edu", true]]);
    const mine = await schoolStudentPage(uc, { page: 1, caseload: true });
    expect(mine.rows.map((row) => row.email)).toEqual(["eve@uc.edu"]);
  });

  it("pages hold 100 students, and only the listed page is logged", async () => {
    world.people = Array.from({ length: 150 }, (_, index) => ({ id: id(0x1000 + index), email: `s${String(index).padStart(3, "0")}@uc.edu`, school: "uc.edu", policy: 5 }));
    const first = await schoolStudentPage(uc, { page: 1, caseload: false });
    expect(first.rows).toHaveLength(LIST_PAGE_SIZE);
    expect(first.hasNext).toBe(true);
    expect(world.log).toHaveLength(100);
    expect(new Set(world.log.map((row) => row.student))).toEqual(new Set(first.rows.map((row) => row.id)));
    const second = await schoolStudentPage(uc, { page: 2, caseload: false });
    expect(second.rows).toHaveLength(50);
    expect(second.hasNext).toBe(false);
    expect(world.log).toHaveLength(150);
  });

  it("loading the same list page twice writes no new rows the second time, in one statement per page", async () => {
    world.people.push({ id: id(0xb2), email: "fay@uc.edu", school: "uc.edu", policy: 5 });
    await schoolStudentPage(uc, { page: 1, caseload: false });
    expect(world.log.map((row) => row.fields)).toEqual(["{list}", "{list}"]);
    const inserts = () => captured.filter((statement) => statement.sql.includes('insert into "advisor_view_log"'));
    expect(inserts()).toHaveLength(1);
    await schoolStudentPage(uc, { page: 1, caseload: false });
    expect(world.log).toHaveLength(2);
    expect(inserts()).toHaveLength(2);
  });

  it("dedupe window: nothing new after 1 hour, a new row after 25 hours", async () => {
    await schoolStudentPage(uc, { page: 1, caseload: false });
    expect(world.log).toHaveLength(1);
    const logged = () => captured.filter((statement) => statement.sql.includes('insert into "advisor_view_log"')).length;
    world.now += 3600_000;
    await schoolStudentPage(uc, { page: 1, caseload: false });
    expect(world.log).toHaveLength(1); // no second row; the statement itself ran but its "not exists" skipped the student
    expect(logged()).toBe(2);
    world.now += 24 * 3600_000; // 25 hours after the first row
    await schoolStudentPage(uc, { page: 1, caseload: false });
    expect(world.log).toHaveLength(2);
  });

  it("after 24 hours the same listing is logged again; a different advisor is logged separately", async () => {
    await schoolStudentPage(uc, { page: 1, caseload: false });
    world.now += 25 * 3600_000;
    await schoolStudentPage(uc, { page: 1, caseload: false });
    await logListViews({ ...uc, userId: id(0xae) }, [ANN]);
    expect(world.log).toHaveLength(3);
  });

  it("detail views are always logged, even right after a listing", async () => {
    await schoolStudentPage(uc, { page: 1, caseload: false });
    await viewStudent(uc, ANN);
    await viewStudent(uc, ANN);
    expect(world.log).toHaveLength(3);
  });

  it("view-log insert throws: the list is not returned", async () => {
    failures.viewLogInsert = true;
    await expect(schoolStudentPage(uc, { page: 1, caseload: false })).rejects.toSatisfy(logFailure);
  });
});

describe("student page", () => {
  it("empty Action sections say so while read.ts is a stub", () => {
    const html = renderToStaticMarkup(
      <StudentDetailView
        detail={{ email: "a@uc.edu", major: null, year: null, goal: null, archetype: null, direction: null, coops: [], action: { skills: { occupationId: null, skills: [] }, projects: [] } }}
      />,
    );
    expect(html).toContain(NO_PROJECT_DATA);
  });

  it("student and model text is shown as text, never markup", async () => {
    const detail = await viewStudent(uc, ANN);
    const html = renderToStaticMarkup(<StudentDetailView detail={detail} />);
    expect(html).toContain("&lt;script&gt;x&lt;/script&gt;");
    expect(html).not.toContain("<script>");
    expect(html).toContain("Build a &lt;b&gt;bracket&lt;/b&gt;");
    expect(html).toContain("Too hard");
    expect(html).toContain("Designed a bracket");
  });

  it("the limited view shows no Action sections", () => {
    const html = renderToStaticMarkup(
      <StudentDetailView detail={{ email: "a@uc.edu", major: null, year: null, goal: null, archetype: null, direction: null, coops: [], action: null }} />,
    );
    expect(html).not.toContain("Projects");
    expect(html).not.toContain("Skill ratings");
  });
});

// ---- Source guards ------------------------------------------------------------------------------

function files(dir: string): string[] {
  return readdirSync(dir).flatMap((name) => {
    const path = join(dir, name);
    return statSync(path).isDirectory() ? files(path) : /\.(ts|tsx)$/.test(name) ? [path] : [];
  });
}
/** Source without comments, so a doc comment naming a table isn't mistaken for a read. */
const codeOnly = (text: string) => text.replace(/\/\*[\s\S]*?\*\//g, "").replace(/^\s*\/\/.*$/gm, "");
const source = (dir: string) => files(dir).map((path) => ({ path: relative(".", path).split(sep).join("/"), text: readFileSync(path, "utf8") }));

describe("source guards", () => {
  it("student view never touches anonymous or service feedback", () => {
    for (const path of [
      "src/features/advisors/access.ts",
      "src/features/advisors/roster.ts",
      "src/features/advisors/full-access.ts",
      "src/features/advisors/components/student-detail.tsx",
      "src/features/advisors/components/advisor-dashboard.tsx",
      "src/app/(app)/advisors/students/[id]/page.tsx",
    ]) {
      const text = codeOnly(readFileSync(path, "utf8"));
      expect(text, path).not.toMatch(/coop_feedback|coopFeedback|coop-feedback\/|service.?feedback|serviceFeedback/i);
    }
  });

  it("read.ts (Ziang's contract file) never reads coop or service feedback tables", () => {
    const text = codeOnly(readFileSync("src/features/action/read.ts", "utf8"));
    // No import of the feedback tables from the schema, and no SQL that names them as tables.
    const schemaImports = [...text.matchAll(/import\s*\{([^}]*)\}\s*from\s*["']@\/db\/schema["']/g)].map((match) => match[1]!).join(",");
    expect(schemaImports).not.toMatch(/\b(coopFeedback|feedback|serviceFeedback)\b/);
    expect(text).not.toMatch(/coop_feedback/);
    expect(text).not.toMatch(/\b(from|join|into|update)\s+"?feedback"?/i);
    expect(text).not.toMatch(/\.(from|innerJoin|leftJoin)\(\s*(coopFeedback|feedback|serviceFeedback)\b/);
  });

  it("users.school is written only by ensureUser at sign-up", () => {
    // Drizzle inserts and updates on users, and raw "update users set ... school =" before its where.
    // profiles.school (what the student types) is a different column and may change.
    const patterns = [
      /\.(update|insert)\(users\)\s*\.(set|values)\(\s*\{[^}]*\bschool\s*:/,
      /update\s+"?users"?\s+set\b(?:(?!\bwhere\b)[\s\S])*?\bschool\s*=/i,
    ];
    const writers = source("src").filter(({ text }) => patterns.some((pattern) => pattern.test(text)));
    expect(writers.map(({ path }) => path)).toEqual(["src/lib/auth.ts"]);
    // The onboarding save's "update users set ${userSet}" fragment never names school.
    const profile = readFileSync("src/features/profile/server.ts", "utf8");
    const userSet = profile.match(/const userSet = sql`([\s\S]*?)`;/)?.[1];
    expect(userSet).toBeDefined();
    expect(userSet).not.toMatch(/\bschool\b/);
    expect(readFileSync("src/lib/auth.ts", "utf8")).toMatch(/\.insert\(users\)\s*\.values\(\{[\s\S]*?school: schoolDomainFromEmail\(email\)/);
  });

  it("no caching under the advisor pages and features", () => {
    for (const { path, text } of [...source("src/features/advisors"), ...source("src/app/(app)/advisors")]) {
      expect(text, path).not.toMatch(/["']use cache|unstable_cache|cacheLife|cacheTag|export const revalidate|force-static/);
    }
  });
});
