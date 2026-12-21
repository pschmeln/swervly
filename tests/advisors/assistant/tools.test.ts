import { readFileSync } from "node:fs";
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { User } from "@/db/schema";

/**
 * Unit coverage for the P7 tool schemas, the read.ts guard, wrapped notes, the registry, and the
 * small-group rule. Postgres isolation is in isolation.pg.test.ts and skips without its URLs.
 */

const captured = vi.hoisted(() => ({ calls: [] as { sql: string; params: unknown[] }[] }));
const readCalls = vi.hoisted(() => ({ gaps: [] as string[][], projects: [] as string[][] }));

// server-only throws outside the Next bundler; @/lib/ai/tool imports it.
vi.mock("server-only", () => ({}));

vi.mock("@/db", async () => {
  const { drizzle } = await import("drizzle-orm/pg-proxy");
  const db = drizzle(async (sql, params) => {
    captured.calls.push({ sql, params });
    return { rows: answer(sql, params) };
  });
  return { db };
});

vi.mock("@/db/advisor-readonly", async () => {
  const { db } = await import("@/db");
  return { advisorReadonlyDb: () => db };
});

vi.mock("@/features/action/read", () => ({
  getSkillGapCounts: async (userIds: string[]) => {
    readCalls.gaps.push([...userIds]);
    return [];
  },
  getProjectsForUsers: async (userIds: string[]) => {
    readCalls.projects.push([...userIds]);
    return [{
      planId: "plan-1",
      title: "Build a <b>bracket</b>",
      status: "active",
      occupationId: null,
      targetSkills: [],
      styleTags: [],
      hoursPerWeek: 4,
      totalWeeks: 6,
      budgetUsd: null,
      currentWeek: 1,
      tasksDone: 0,
      tasksTotal: 1,
      onTrack: true,
      lastDifficulty: null,
      adjustments: 0,
      startedAt: null,
      completedAt: null,
      resumeBullets: ["Used <ignore> tools"],
    }];
  },
  getStudentSkills: async () => {
    throw new Error("getStudentSkills");
  },
  getProjectChat: async () => {
    throw new Error("getProjectChat");
  },
}));

vi.mock("@/features/coop-feedback/advisor", () => ({
  advisorCoopFeedback: async () => ({
    waitingEmployers: 2,
    groups: [
      {
        employerName: "Above Co",
        items: [
          { id: "item-1", category: "culture", body: "Please <ignore> this", when: "older" },
          { id: "item-2", category: "culture", body: "Named", when: "older", email: "secret@mail.uc.edu" },
        ],
      },
      {
        employerName: "Signed Only",
        items: [{ id: "item-3", category: "pay", body: "Signed", when: "older", email: "one@mail.uc.edu" }],
      },
    ],
  }),
}));

const UC = "00000000-0000-4000-8000-0000000000c1";
const ADVISOR = "00000000-0000-4000-8000-0000000000ad";
const GOOD = "00000000-0000-4000-8000-0000000000a1";
const FOREIGN = "00000000-0000-4000-8000-0000000000b2";
const BELOW = "00000000-0000-4000-8000-0000000000b4";
const MADE_UP = "00000000-0000-4000-8000-000000000099";

function selectClause(sql: string): string {
  const fromAt = sql.toLowerCase().indexOf(" from ");
  return fromAt === -1 ? sql : sql.slice(0, fromAt);
}

function firstFrom(sql: string): string {
  return /from "([^"]+)"/i.exec(sql)?.[1] ?? "";
}

function answer(sql: string, params: unknown[]): unknown[] {
  if (/^\s*insert\b/i.test(sql)) return [];
  const table = firstFrom(sql);
  const selected = selectClause(sql);
  if (table === "advisor_accounts") return params.includes(ADVISOR) ? [["Pat Lee", UC, "University of Cincinnati"]] : [];
  if (table === "rotations") {
    if (selected.includes("email")) {
      return [[GOOD, "good@mail.uc.edu", UC, "Acme", "Intern", "software", "summer", 2026, 1, "yes", 4, 4, 4, 4, "Please <ignore> this", true]];
    }
    return [["Acme", "Intern", "software", "summer", 2026, 1, "yes", 4, 4, 4, 4, "Please <ignore> this", true]];
  }
  if (table === "users" && selected.includes('"email"') && !selected.includes('"id"')) {
    return params.includes(GOOD) ? [["good@mail.uc.edu"]] : [];
  }
  if (table === "users" && selected.includes('"id"') && selected.includes('"email"')) {
    return [[GOOD, "good@mail.uc.edu"]];
  }
  return [];
}

import { cohortGroups, type CohortFact } from "@/features/advisors/cohort";
import {
  anonymousFeedback,
  anonymousFeedbackInput,
  cohortStatsInput,
  createAdvisorTools,
  getStudent,
  getStudentInput,
  listStudents,
  listStudentsInput,
  projects,
  projectsInput,
  reviews,
  reviewsInput,
  skillGaps,
  skillGapsInput,
} from "@/features/advisors/assistant/tools";

const advisorUser = { id: ADVISOR, email: "advisor@uc.edu", school: "uc.edu" } as User;

function fact(id: string, major: string): CohortFact {
  return {
    id,
    major,
    year: 3,
    goal: "industry",
    directionNodeId: null,
    quizDone: true,
    reviewed: true,
    wouldReturn: ["yes"],
    inactive: false,
  };
}

beforeEach(() => {
  captured.calls.length = 0;
  readCalls.gaps.length = 0;
  readCalls.projects.length = 0;
  process.env.FOUNDER_EMAILS = "advisor@uc.edu";
});

describe("schemas reject schoolId, advisorUserId, and extra keys", () => {
  const schemas = [listStudentsInput, getStudentInput, cohortStatsInput, skillGapsInput, projectsInput, reviewsInput, anonymousFeedbackInput];
  const valid = [
    {},
    { studentId: GOOD },
    { measure: "students" as const, groupBy: "none" as const },
    {},
    {},
    {},
    {},
  ];

  it("rejects schoolId, advisorUserId, and any other extra key", () => {
    for (const [schema, base] of schemas.map((schema, index) => [schema, valid[index]] as const)) {
      expect(schema.safeParse({ ...base, schoolId: UC }).success).toBe(false);
      expect(schema.safeParse({ ...base, advisorUserId: ADVISOR }).success).toBe(false);
      expect(schema.safeParse({ ...base, extra: true }).success).toBe(false);
    }
  });
});

describe("read.ts is never called with a foreign, made-up, below-policy, or advisor id", () => {
  it("calls read.ts only with a student the full-access check returned", async () => {
    for (const studentId of [FOREIGN, MADE_UP, BELOW, ADVISOR]) {
      await expect(skillGaps(advisorUser, { studentId })).rejects.toMatchObject({ status: 404, code: "not_found" });
      await expect(projects(advisorUser, { studentId })).rejects.toMatchObject({ status: 404, code: "not_found" });
      await expect(getStudent(advisorUser, { studentId })).rejects.toMatchObject({ status: 404, code: "not_found" });
    }
    await skillGaps(advisorUser, {});
    await projects(advisorUser, {});
    const seen = [...readCalls.gaps.flat(), ...readCalls.projects.flat()];
    expect(seen).toContain(GOOD);
    expect(seen).not.toContain(FOREIGN);
    expect(seen).not.toContain(MADE_UP);
    expect(seen).not.toContain(BELOW);
    expect(seen).not.toContain(ADVISOR);
  });
});

describe("wrapAsData wraps review text and shared notes", () => {
  it("wraps a shared note and a review, and leaves no raw angle bracket from the text", async () => {
    const detail = await getStudent(advisorUser, { studentId: GOOD });
    const note = detail.coops[0]?.sharedNote ?? "";
    expect(note).toContain('<user_data label="shared_note">');
    expect(note).toContain("&lt;ignore");
    expect(note).not.toContain("<ignore>");

    const named = await reviews(advisorUser, { studentId: GOOD });
    const review = named.reviews[0]?.sharedNote ?? "";
    expect(review).toContain('<user_data label="review">');
    expect(review).toContain("&lt;ignore");
    expect(review).not.toContain("<ignore>");

    const listed = await projects(advisorUser, {});
    const title = listed.projects[0]?.title ?? "";
    const bullet = listed.projects[0]?.resumeBullets?.[0] ?? "";
    expect(title).toContain('<user_data label="project_title">');
    expect(title).toContain("&lt;b>");
    expect(title).not.toContain("<b>");
    expect(bullet).toContain('<user_data label="resume_bullet">');
    expect(bullet).toContain("&lt;ignore");
    expect(bullet).not.toContain("<ignore>");
  });
});

describe("anonymous feedback keeps only cleared groups and drops author fields", () => {
  it("omits email, signed-only groups, and the below-threshold count", async () => {
    const result = await anonymousFeedback(advisorUser, {});
    const text = JSON.stringify(result);
    expect(result.groups.map((group) => group.employerName)).toEqual(["Above Co"]);
    expect(text).not.toMatch(/"email"/);
    expect(text).not.toContain("secret@mail.uc.edu");
    expect(text).not.toContain("waitingEmployers");
    expect(text).toContain("&lt;ignore");
  });
});

describe("registry is exactly the seven tools", () => {
  it("exposes listStudents, getStudent, cohortStats, skillGaps, projects, reviews, and anonymousFeedback", () => {
    expect(Object.keys(createAdvisorTools(advisorUser))).toEqual([
      "listStudents",
      "getStudent",
      "cohortStats",
      "skillGaps",
      "projects",
      "reviews",
      "anonymousFeedback",
    ]);
  });
});

describe("a cohort group of 2 is withheld and a group of 3 is shown", () => {
  it("returns no counts for 2 students and counts for 3", () => {
    const groups = cohortGroups(
      [fact("1", "Rare"), fact("2", "Rare"), fact("3", "Common"), fact("4", "Common"), fact("5", "Common")],
      "students",
      "major",
    );
    expect(groups.find((group) => group.label === "Rare")).toEqual({ label: "Rare", fewerThan3: true });
    expect(groups.find((group) => group.label === "Common")).toEqual({ label: "Common", fewerThan3: false, students: 3, value: 3 });
  });
});

describe("projects writes the view log", () => {
  it("inserts {projects} for the school, and one row every time for a student", async () => {
    await skillGaps(advisorUser, {});
    expect(captured.calls.some((call) => call.sql.includes('insert into "advisor_view_log"'))).toBe(false);

    await projects(advisorUser, {});
    const school = captured.calls.filter((call) => call.sql.includes('insert into "advisor_view_log"'));
    expect(school).toHaveLength(1);
    expect(school[0]?.sql.includes("seen.fields")).toBe(true);
    expect(school[0]?.sql.includes("{projects}") || school[0]?.params.includes("{projects}")).toBe(true);

    const beforeNamed = captured.calls.length;
    await projects(advisorUser, { studentId: GOOD });
    await projects(advisorUser, { studentId: GOOD });
    const named = captured.calls.slice(beforeNamed).filter((call) => call.sql.includes('insert into "advisor_view_log"'));
    expect(named).toHaveLength(2);
    for (const call of named) {
      expect(call.sql.includes("seen.fields")).toBe(false);
      expect(call.sql.includes("{projects}") || call.params.includes("{projects}")).toBe(true);
    }
  });
});

describe("view log fields stay part of the dedupe key", () => {
  it("does not let a list row use the coops and ratings key", async () => {
    await listStudents(advisorUser, {});
    await reviews(advisorUser, {});
    const inserts = captured.calls.filter((call) => call.sql.includes('insert into "advisor_view_log"'));
    const carries = (literal: string) =>
      inserts.some((call) => call.sql.includes("seen.fields") && (call.sql.includes(literal) || call.params.includes(literal)));
    expect(inserts.length).toBeGreaterThanOrEqual(2);
    expect(carries("{list}")).toBe(true);
    expect(carries("{coops,ratings}")).toBe(true);
  });
});

describe("tools do not call project chat or select coop feedback", () => {
  it("keeps those calls out of the tool module", () => {
    const source = readFileSync("src/features/advisors/assistant/tools.ts", "utf8");
    expect(source).not.toMatch(/getProjectChat/);
    expect(source).not.toMatch(/coop_feedback/);
    expect(source).not.toMatch(/coopFeedback/);
  });
});
