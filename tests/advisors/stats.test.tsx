import { readFileSync } from "node:fs";
import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const captured: { sql: string; params: unknown[] }[] = [];
let respond: (sql: string, params: unknown[]) => unknown[] = () => [];

vi.mock("@/db", async () => {
  const { drizzle } = await import("drizzle-orm/pg-proxy");
  const db = drizzle(async (sql, params) => {
    captured.push({ sql, params });
    return { rows: respond(sql, params) };
  });
  return { db: Object.assign(db, { batch: async (queries: readonly PromiseLike<unknown>[]) => { const out: unknown[] = []; for (const query of queries) out.push(await query); return out; } }) };
});

const state = vi.hoisted(() => ({
  gaps: [] as { occupationId: string; skillId: string; name: string; studentsWithGap: number; avgGap: number }[],
  projects: [] as {
    planId: string;
    title: string;
    status: "draft" | "active" | "done";
    occupationId: string | null;
    targetSkills: { skillId: string; name: string }[];
    styleTags: string[];
    hoursPerWeek: number | null;
    totalWeeks: number | null;
    budgetUsd: number | null;
    currentWeek: number | null;
    tasksDone: number;
    tasksTotal: number;
    onTrack: boolean;
    lastDifficulty: "too_easy" | "about_right" | "too_hard" | null;
    adjustments: number;
    startedAt: string | null;
    completedAt: string | null;
    resumeBullets: string[] | null;
  }[],
  gapCalls: [] as string[][],
  projectCalls: [] as string[][],
  feedbackCalls: [] as { userId: string; schoolId: string; fullAccess: boolean }[],
  feedback: { groups: [] as { employerName: string; items: { id: string; category: "workload" | "mentorship" | "safety" | "pay" | "culture" | "other"; body: string; when: "last_12_months" | "older"; email?: string }[] }[], waitingEmployers: 0 },
}));

vi.mock("@/features/action/read", () => ({
  getSkillGapCounts: async (ids: string[]) => {
    state.gapCalls.push([...ids]);
    return state.gaps;
  },
  getProjectsForUsers: async (ids: string[]) => {
    state.projectCalls.push([...ids]);
    return state.projects;
  },
}));

vi.mock("@/features/coop-feedback/advisor", () => ({
  advisorCoopFeedback: async (advisor: { userId: string; fullAccess: boolean; school: { id: string } }) => {
    state.feedbackCalls.push({ userId: advisor.userId, schoolId: advisor.school.id, fullAccess: advisor.fullAccess });
    return state.feedback;
  },
}));

import { AdvisorDashboardView } from "@/features/advisors/components/advisor-dashboard";
import { AdvisorStatsCard, FEEDBACK_NOTE, FILTER_HINT } from "@/features/advisors/components/advisor-stats";
import { NO_PROJECT_DATA } from "@/features/advisors/components/student-detail";
import {
  anonymousCategoryCounts,
  biggestSkillGaps,
  BIGGEST_GAP_LIMIT,
  chosenDirections,
  listInactive,
  loadAdvisorStats,
  median,
  projectCounts,
  wouldGoBackByCompany,
  type AdvisorStatsReady,
  type ProjectCounts,
} from "@/features/advisors/stats";
import type { ApprovedAdvisor } from "@/features/advisors/server";
import { atlasGraph } from "@/features/atlas/graph";
import { buildAdvisorFeedback, type AdvisorFeedbackRow } from "@/features/coop-feedback/release";
import { emailHmac } from "@/lib/email-hash";
import type { ProjectSummary } from "@/features/action/read";

const SECRET = "test-secret-that-is-long-enough-1234567890";
const UC = "00000000-0000-4000-8000-0000000000c1";
const OSU = "00000000-0000-4000-8000-0000000000c2";
const NOW = new Date("2026-12-15T00:00:00.000Z");
const DAY = 86_400_000;
const id = (n: number) => `00000000-0000-4000-8000-${n.toString(16).padStart(12, "0")}`;
const ANN = id(1);
const CAT = id(2);
const PEND = id(3);
const DOT = id(4);
const BEN = id(5);
const BOSS = id(6);

type Person = {
  id: string;
  email: string;
  school: "uc" | "osu";
  policy: number;
  onboarded: boolean;
  approvedAdvisor?: boolean;
  anyAdvisor?: boolean;
  onRoster?: boolean;
  grant?: boolean;
  activeAt: string;
};
type Rotation = { userId: string; school: "uc" | "osu"; company: string; wouldReturn: string; rotationNumber: number };

const world: { people: Person[]; marks: { userId: string; nodeId: string }[]; rotations: Rotation[] } = { people: [], marks: [], rotations: [] };

const full: ApprovedAdvisor = { userId: id(0xad), displayName: "Pat Lee", school: { id: UC, name: "University of Cincinnati" }, fullAccess: true };
const limited: ApprovedAdvisor = { ...full, fullAccess: false };

function daysAgo(days: number): string {
  return new Date(NOW.getTime() - days * DAY).toISOString();
}

function cohortPeople(sql: string, params: unknown[]): Person[] {
  const schoolOk = sql.includes('"school_domains"."domain" = "users"."school"') && params.includes(UC);
  let people = schoolOk ? world.people.filter((person) => person.school === "uc") : [...world.people];
  if (sql.includes('"users"."id" in')) people = people.filter((person) => params.includes(person.id));
  if (sql.includes('"users"."privacy_policy_version" >=')) people = people.filter((person) => person.policy >= 5);
  if (sql.includes('"users"."onboarded_at" is not null')) people = people.filter((person) => person.onboarded);
  if (sql.includes("advisor_accounts") && sql.includes("'approved'")) people = people.filter((person) => !person.approvedAdvisor);
  else if (sql.includes("advisor_accounts")) people = people.filter((person) => !person.anyAdvisor && !person.approvedAdvisor);
  return people.sort((left, right) => left.email.localeCompare(right.email) || left.id.localeCompare(right.id));
}

function answer(sql: string, params: unknown[]): unknown[] {
  if (sql.includes('insert into "advisor_view_log"') || sql.trim().startsWith('insert into "advisor_view_log"')) return [];
  if (sql.includes("greatest")) return cohortPeople(sql, params).map((person) => [person.id, person.email, person.activeAt]);
  if (sql.includes('from "advisor_grants"')) {
    return world.people.filter((person) => person.grant).map((person) => [person.id, person.email]);
  }
  if (sql.includes('from "advisor_roster"')) {
    return world.people.filter((person) => person.onRoster).map((person) => [emailHmac(person.email, SECRET)]);
  }
  if (sql.includes("career_atlas_marks")) {
    if (!sql.includes('"school_domains"."domain" = "users"."school"') || !params.includes(UC)) return [];
    return world.marks.filter((mark) => params.includes(mark.userId)).map((mark) => [mark.userId, mark.nodeId]);
  }
  if (sql.includes('from "rotations"')) {
    const schoolOk = sql.includes('"school_domains"."domain" = "users"."school"') && params.includes(UC);
    const idFiltered = sql.includes('"rotations"."user_id" in');
    return world.rotations
      .filter((row) => (schoolOk ? row.school === "uc" : true) && (idFiltered ? params.includes(row.userId) : true))
      .map((row) => [row.userId, row.company, row.wouldReturn, row.rotationNumber]);
  }
  return [];
}

function project(over: Partial<ProjectSummary> = {}): ProjectSummary {
  return {
    planId: "p",
    title: "Bracket",
    status: "draft",
    occupationId: null,
    targetSkills: [],
    styleTags: [],
    hoursPerWeek: null,
    totalWeeks: null,
    budgetUsd: null,
    currentWeek: null,
    tasksDone: 0,
    tasksTotal: 0,
    onTrack: false,
    lastDifficulty: null,
    adjustments: 0,
    startedAt: null,
    completedAt: null,
    resumeBullets: null,
    ...over,
  };
}

function ready(over: Partial<AdvisorStatsReady> = {}): AdvisorStatsReady {
  return {
    available: true,
    scope: "roster",
    studentCount: 1,
    directions: [],
    withoutDirection: 0,
    gaps: null,
    projects: null,
    inactive: [],
    wouldGoBack: [],
    feedback: null,
    ...over,
  };
}

beforeEach(() => {
  captured.length = 0;
  respond = answer;
  state.gaps = [];
  state.projects = [];
  state.gapCalls = [];
  state.projectCalls = [];
  state.feedbackCalls = [];
  state.feedback = { groups: [], waitingEmployers: 0 };
  process.env.EMAIL_HASH_SECRET = SECRET;
  world.people = [
    { id: ANN, email: "a.ann@mail.uc.edu", school: "uc", policy: 5, onboarded: true, onRoster: true, grant: true, activeAt: daysAgo(40) },
    { id: CAT, email: "c.cat@mail.uc.edu", school: "uc", policy: 5, onboarded: true, activeAt: daysAgo(10) },
    { id: PEND, email: "p.pend@mail.uc.edu", school: "uc", policy: 5, onboarded: true, anyAdvisor: true, onRoster: true, grant: true, activeAt: daysAgo(30) },
    { id: DOT, email: "d.dot@mail.uc.edu", school: "uc", policy: 4, onboarded: true, activeAt: daysAgo(90) },
    { id: BEN, email: "b.ben@osu.edu", school: "osu", policy: 5, onboarded: true, activeAt: daysAgo(90) },
    { id: BOSS, email: "boss@mail.uc.edu", school: "uc", policy: 5, onboarded: true, approvedAdvisor: true, anyAdvisor: true, activeAt: daysAgo(90) },
  ];
  world.marks = [];
  world.rotations = [
    { userId: ANN, school: "uc", company: "GE Aerospace", wouldReturn: "no", rotationNumber: 1 },
    { userId: ANN, school: "uc", company: "GE Aerospace", wouldReturn: "yes", rotationNumber: 2 },
    { userId: CAT, school: "uc", company: "Honda", wouldReturn: "maybe", rotationNumber: 1 },
    { userId: DOT, school: "uc", company: "Hidden Co", wouldReturn: "yes", rotationNumber: 1 },
    { userId: BEN, school: "osu", company: "OSU Corp", wouldReturn: "yes", rotationNumber: 1 },
  ];
});

afterEach(() => {
  delete process.env.EMAIL_HASH_SECRET;
});

describe("pure group counts", () => {
  const occupation = [...atlasGraph().nodes.values()].find((node) => node.id.startsWith("occ:"))!;

  it("counts a direction one student chose, and keeps an unknown id", () => {
    const result = chosenDirections([occupation.id, null, "not-a-node"]);
    expect(result.rows).toEqual([
      { label: occupation.title, students: 1 },
      { label: "not-a-node", students: 1 },
    ]);
    expect(result.withoutDirection).toBe(1);
  });

  it("keeps the biggest gaps per direction and drops a non-positive gap", () => {
    const skills = Array.from({ length: BIGGEST_GAP_LIMIT + 1 }, (_, index) => ({
      occupationId: occupation.id,
      skillId: `s${index}`,
      name: `Skill ${index}`,
      studentsWithGap: 1,
      avgGap: index + 1,
    }));
    const groups = biggestSkillGaps([
      ...skills,
      { occupationId: occupation.id, skillId: "s0", name: "Skill 0", studentsWithGap: 4, avgGap: 9 },
      { occupationId: occupation.id, skillId: "zero", name: "None", studentsWithGap: 0, avgGap: 0 },
      { occupationId: "missing-direction", skillId: "x", name: "Welding", studentsWithGap: 2, avgGap: 1 },
    ]);
    expect(groups[0]?.direction).toBe(occupation.title);
    expect(groups[0]?.skills).toHaveLength(BIGGEST_GAP_LIMIT);
    expect(groups[0]?.skills[0]).toMatchObject({ skillId: "s0", avgGap: 9, studentsWithGap: 4 });
    expect(groups[0]?.skills.some((skill) => skill.avgGap === 1)).toBe(false);
    expect(groups[1]).toMatchObject({ direction: "missing-direction", skills: [{ name: "Welding" }] });
  });

  it("counts started, on-track, finished, harder, easier, and the median of planned hours", () => {
    const counts: ProjectCounts = projectCounts([
      project(),
      project({ planId: "dated", startedAt: "2026-01-01T00:00:00.000Z" }),
      project({ planId: "active", status: "active", onTrack: true, lastDifficulty: "too_hard", hoursPerWeek: 4 }),
      project({ planId: "behind", status: "active", onTrack: false, hoursPerWeek: 10 }),
      project({ planId: "done", status: "done", onTrack: true, lastDifficulty: "too_easy", hoursPerWeek: -1 }),
      project({ planId: "blank", status: "active", hoursPerWeek: Number.NaN }),
    ]);
    expect(counts).toEqual({ started: 5, onTrack: 1, finished: 1, madeHarder: 1, madeEasier: 1, medianHoursPerWeek: 7 });
    expect(median([])).toBeNull();
    expect(median([4, 8, 10])).toBe(8);
    expect(projectCounts([project({ hoursPerWeek: null })])).toMatchObject({ started: 0, medianHoursPerWeek: null });
  });

  it("lists a student at exactly 30 days and not one millisecond sooner", () => {
    const at = new Date(NOW.getTime() - 30 * DAY);
    const listed = listInactive(
      [
        { id: ANN, email: "a@mail.uc.edu", activeAt: at },
        { id: CAT, email: "c@mail.uc.edu", activeAt: new Date(at.getTime() + 1) },
      ],
      NOW,
    );
    expect(listed).toEqual([{ id: ANN, email: "a@mail.uc.edu", days: 30 }]);
  });

  it("counts one student's latest answer at a company", () => {
    expect(
      wouldGoBackByCompany([
        { userId: ANN, company: "GE Aerospace", wouldReturn: "no", rotationNumber: 1 },
        { userId: ANN, company: "GE Aerospace", wouldReturn: "yes", rotationNumber: 2 },
        { userId: ANN, company: "  ", wouldReturn: "yes", rotationNumber: 1 },
        { userId: ANN, company: "Honda", wouldReturn: "later", rotationNumber: 1 },
      ]),
    ).toEqual([{ company: "GE Aerospace", students: 1, yes: 1, maybe: 0, no: 0, percentYes: 100 }]);
  });

  it("counts anonymous categories only after the threshold, with no names", () => {
    const monday = new Date("2026-12-07T00:00:00.000Z");
    const now = new Date("2026-12-09T12:00:00.000Z");
    let n = 0;
    const row = (author: string, category: AdvisorFeedbackRow["category"], extra: Partial<AdvisorFeedbackRow> = {}): AdvisorFeedbackRow => {
      n += 1;
      return {
        id: `f0000000-0000-4000-8000-${String(n).padStart(12, "0")}`,
        employerId: extra.employerId === undefined ? "e0000000-0000-4000-8000-000000000001" : extra.employerId,
        employerListName: "Secret Employer",
        employerName: "Secret Employer",
        category,
        body: `body ${author} must not leak`,
        showName: false,
        createdAt: new Date(monday.getTime() - 3 * DAY),
        authorKey: `key-${author}`,
        email: null,
        ...extra,
      };
    };
    const below = anonymousCategoryCounts(buildAdvisorFeedback([row("a", "culture"), row("b", "culture")], now));
    expect(below.every((item) => item.count === 0)).toBe(true);
    expect(JSON.stringify(below)).not.toContain("Secret Employer");

    const signedOnly = anonymousCategoryCounts(
      buildAdvisorFeedback([row("c", "pay", { showName: true, email: "c.student@mail.uc.edu", createdAt: now })], now),
    );
    expect(signedOnly.every((item) => item.count === 0)).toBe(true);
    expect(JSON.stringify(signedOnly)).not.toContain("c.student@mail.uc.edu");

    const released = buildAdvisorFeedback(
      [
        row("a", "workload"),
        row("b", "workload"),
        row("c", "mentorship"),
        row("d", "pay", { showName: true, email: "d.student@mail.uc.edu" }),
        row("e", "culture", { employerId: "e0000000-0000-4000-8000-000000000002", employerListName: "Other Co" }),
        row("f", "culture", { employerId: "e0000000-0000-4000-8000-000000000002", employerListName: "Other Co" }),
      ],
      now,
    );
    const counts = anonymousCategoryCounts(released);
    expect(counts).toEqual([
      { label: "Workload", count: 2 },
      { label: "Mentorship", count: 1 },
      { label: "Safety", count: 0 },
      { label: "Pay", count: 0 },
      { label: "Culture", count: 0 },
      { label: "Other", count: 0 },
    ]);
    const text = JSON.stringify(counts);
    expect(text).not.toMatch(/Secret Employer|Other Co|student@|authorKey|body /);
  });
});

describe("loading a cohort", () => {
  const occupation = [...atlasGraph().nodes.values()].find((node) => node.id.startsWith("occ:"))!;

  beforeEach(() => {
    world.marks = [
      { userId: ANN, nodeId: occupation.id },
      { userId: CAT, nodeId: occupation.id },
    ];
    state.feedback = {
      groups: [
        {
          employerName: "Secret Employer",
          items: [
            { id: "1", category: "workload", body: "secret body that must not leak", when: "last_12_months" },
            { id: "2", category: "pay", body: "signed body", when: "last_12_months", email: "secret@mail.uc.edu" },
          ],
        },
      ],
      waitingEmployers: 4,
    };
    state.projects = [project({ planId: "active", status: "active", onTrack: true, hoursPerWeek: 6, lastDifficulty: "too_hard" })];
    state.gaps = [{ occupationId: occupation.id, skillId: "cad", name: "<CAD>", studentsWithGap: 2, avgGap: 3.25 }];
  });

  it("rejects a school id or a user id before any query", async () => {
    await expect(loadAdvisorStats(full, { caseload: true, userId: BEN, schoolId: OSU }, NOW)).rejects.toMatchObject({
      status: 400,
      message: "That request isn't valid.",
    });
    expect(captured).toEqual([]);
    expect(state.projectCalls).toEqual([]);
    expect(state.feedbackCalls).toEqual([]);
  });

  it("full access counts the whole school, logs only the inactive names, and keeps feedback to categories", async () => {
    const stats = await loadAdvisorStats(full, { caseload: false }, NOW);
    expect(stats.available).toBe(true);
    if (!stats.available) return;
    expect(stats.scope).toBe("school");
    expect(stats.studentCount).toBe(3);
    expect(state.projectCalls).toEqual([[ANN, CAT, PEND]]);
    expect(state.gapCalls).toEqual([[ANN, CAT, PEND]]);
    expect(stats.inactive.map((student) => student.email)).toEqual(["a.ann@mail.uc.edu", "p.pend@mail.uc.edu"]);
    expect(stats.inactive.map((student) => student.days)).toEqual([40, 30]);
    expect(stats.directions).toEqual([{ label: occupation.title, students: 2 }]);
    expect(stats.withoutDirection).toBe(1);
    expect(stats.wouldGoBack.map((row) => row.company)).toEqual(["GE Aerospace", "Honda"]);
    expect(stats.wouldGoBack[0]).toMatchObject({ yes: 1, no: 0, students: 1, percentYes: 100 });
    expect(stats.projects).toMatchObject({ started: 1, onTrack: 1, madeHarder: 1, medianHoursPerWeek: 6 });
    expect(stats.feedback?.find((row) => row.label === "Workload")?.count).toBe(1);
    expect(stats.feedback?.find((row) => row.label === "Pay")?.count).toBe(0);
    const feedbackText = JSON.stringify(stats.feedback);
    expect(feedbackText).not.toMatch(/Secret Employer|secret body|secret@|waitingEmployers|author/);
    expect(state.feedbackCalls).toEqual([{ userId: full.userId, schoolId: UC, fullAccess: true }]);

    const cohortSql = captured.find((statement) => statement.sql.includes("greatest"))?.sql ?? "";
    expect(cohortSql).toContain('"reviews"."updated_at"');
    expect(cohortSql).toContain('"review_rotation"."user_id" = "users"."id"');
    expect(cohortSql).not.toContain('on "id" =');
    const marksSql = captured.find((statement) => statement.sql.includes("career_atlas_marks") && !statement.sql.includes("greatest"));
    const reviewSql = captured.find((statement) => statement.sql.includes('from "rotations"') && !statement.sql.includes("greatest"));
    expect(marksSql?.sql).toContain('"school_domains"."domain" = "users"."school"');
    expect(marksSql?.params).toContain(UC);
    expect(reviewSql?.sql).toContain('"rotations"."user_id" in');
    expect(reviewSql?.sql).toContain('"school_domains"."domain" = "users"."school"');
    expect(reviewSql?.sql).not.toMatch(/pay_hourly|free_text/);
    expect(reviewSql?.params).not.toContain(BEN);
    const sqlText = captured.map((statement) => statement.sql).join("\n");
    expect(sqlText).toContain("greatest");
    expect(sqlText).toContain('"school_domains"."domain" = "users"."school"');
    expect(sqlText).toContain('"users"."privacy_policy_version" >=');
    expect(sqlText).not.toMatch(/pay_hourly|free_text|author_user_id|coop_feedback/);
    expect(captured.every((statement) => !statement.params.includes(OSU))).toBe(true);
    expect(captured.some((statement) => statement.params.includes(UC))).toBe(true);
    const log = captured.find((statement) => statement.sql.includes('insert into "advisor_view_log"'));
    expect(log?.sql).toContain("interval '24 hours'");
    expect(log?.params).toEqual(expect.arrayContaining([full.userId, full.displayName, UC, "{list}", ANN, PEND]));
    expect(log?.params).not.toContain(CAT);
    expect(log?.params).not.toContain(BEN);
    expect(log?.params).not.toContain(DOT);
    expect(log?.params).not.toContain(BOSS);
  });

  it("My caseload drops students who are not on the roster", async () => {
    const stats = await loadAdvisorStats(full, { caseload: true }, NOW);
    if (!stats.available) throw new Error("caseload should be available");
    expect(stats.scope).toBe("caseload");
    expect(state.projectCalls).toEqual([[ANN, PEND]]);
    expect(stats.inactive.map((student) => student.id)).toEqual([ANN, PEND]);
    expect(stats.wouldGoBack.map((row) => row.company)).toEqual(["GE Aerospace"]);
    expect(captured.some((statement) => statement.sql.includes('from "advisor_roster"'))).toBe(true);
    expect(captured.some((statement) => statement.sql.includes('from "advisor_grants"'))).toBe(false);
  });

  it("without the roster secret, caseload does not fall back to the whole school", async () => {
    delete process.env.EMAIL_HASH_SECRET;
    const stats = await loadAdvisorStats(full, { caseload: true }, NOW);
    expect(stats).toEqual({ available: false, reason: "caseload" });
    expect(captured).toEqual([]);
    expect(state.projectCalls).toEqual([]);
    expect(state.feedbackCalls).toEqual([]);
  });

  it("an advisor without full access stays on the opted-in roster and gets no anonymous feedback", async () => {
    const stats = await loadAdvisorStats(limited, { caseload: true }, NOW);
    if (!stats.available) throw new Error("roster should be available");
    expect(stats.scope).toBe("roster");
    expect(stats.feedback).toBeNull();
    expect(state.feedbackCalls).toEqual([]);
    expect(state.projectCalls).toEqual([[ANN]]);
    expect(stats.inactive.map((student) => student.email)).toEqual(["a.ann@mail.uc.edu"]);
    expect(stats.wouldGoBack.map((row) => row.company)).toEqual(["GE Aerospace"]);
    const sqlText = captured.map((statement) => statement.sql).join("\n");
    expect(sqlText).toContain('from "advisor_grants"');
    expect(sqlText).toContain('"users"."id" in');
    expect(sqlText).toContain('"school_domains"."domain" = "users"."school"');
    expect(sqlText).not.toContain("privacy_policy_version");
    expect(captured.every((statement) => !statement.params.includes(OSU))).toBe(true);
    expect(captured.some((statement) => statement.params.includes(CAT))).toBe(false);
  });

  it("without the roster secret, a limited advisor does not see a school list", async () => {
    delete process.env.EMAIL_HASH_SECRET;
    await expect(loadAdvisorStats(limited, { caseload: false }, NOW)).resolves.toEqual({ available: false, reason: "roster" });
    expect(captured).toEqual([]);
  });
});

describe("the stats card", () => {
  it("shows empty read-layer sections as no project data, and escapes names", () => {
    const html = renderToStaticMarkup(
      <AdvisorStatsCard
        stats={ready({
          scope: "school",
          studentCount: 1,
          directions: [{ label: "<Design>", students: 1 }],
          gaps: [{ occupationId: "occ", direction: "<Dir>", skills: [{ skillId: "s", name: "<CAD>", studentsWithGap: 1, avgGap: 3.25 }] }],
          projects: { started: 2, onTrack: 1, finished: 0, madeHarder: 1, madeEasier: 0, medianHoursPerWeek: 7.5 },
          inactive: [{ id: ANN, email: "a.ann@mail.uc.edu", days: 40 }],
          wouldGoBack: [{ company: "<GE>", students: 1, yes: 1, maybe: 0, no: 0, percentYes: 100 }],
          feedback: [
            { label: "Workload", count: 0 },
            { label: "Mentorship", count: 0 },
            { label: "Safety", count: 0 },
            { label: "Pay", count: 0 },
            { label: "Culture", count: 0 },
            { label: "Other", count: 0 },
          ],
        })}
      />,
    );
    expect(html).toContain(FILTER_HINT);
    expect(html).toContain(FEEDBACK_NOTE);
    expect(html).toContain("No anonymous feedback has cleared the three-student bar yet.");
    expect(html).toContain("&lt;Design&gt;");
    expect(html).toContain("&lt;CAD&gt;");
    expect(html).toContain("&lt;GE&gt;");
    expect(html).not.toContain("<CAD>");
    expect(html).toContain("3.3");
    expect(html).toContain("7.5");
    expect(html).toContain("Too hard on the last check-in");
    expect(html).toContain(`/advisors/students/${ANN}`);
    expect(html).toContain("break-all");
    expect(html).toContain("flex-wrap");
    expect(html).toContain("min-h-12");
    expect(html).toContain("1 student");
  });

  it("says when the read layer has nothing, and a roster card has no whole-school filter or feedback", () => {
    const html = renderToStaticMarkup(<AdvisorStatsCard stats={ready()} />);
    expect(html).toContain(NO_PROJECT_DATA);
    expect(html).toContain("not a list of the whole school");
    expect(html).not.toContain(FILTER_HINT);
    expect(html).not.toContain("Anonymous feedback");
    expect(html).not.toContain("@");
  });

  it("a missing caseload shows the existing off message and no names", () => {
    const html = renderToStaticMarkup(
      <AdvisorDashboardView
        dashboard={{ rosterEnabled: false, rosterSize: 0, roster: emptyStats(), school: emptyStats(), students: [], studentList: null }}
        stats={{ available: false, reason: "caseload" }}
      />,
    );
    expect(html).toContain("My caseload needs the roster");
    expect(html).not.toContain("@");
  });
});

function emptyStats() {
  return { students: null, onboarded: null, quizDone: null, reviewed: null, topDirections: [], topCompanies: [] };
}

describe("source", () => {
  it("the loader calls the read layer and the feedback function, and never the feedback table", () => {
    const text = readFileSync("src/features/advisors/stats.ts", "utf8");
    expect(text).toMatch(/getSkillGapCounts/);
    expect(text).toMatch(/getProjectsForUsers/);
    expect(text).toMatch(/advisorCoopFeedback/);
    expect(text).not.toMatch(/\bcoop_feedback\b/);
    expect(text).not.toMatch(/import\s*\{[^}]*\bcoopFeedback\b/);
    expect(text).not.toMatch(/authorUserId|authorKey|payHourly|freeText/);
  });

  it("the advisors page still awaits the policy gate first", () => {
    const text = readFileSync("src/app/(app)/advisors/page.tsx", "utf8");
    const body = text.slice(text.indexOf("export default async function"));
    expect(body.match(/await\s+([\s\S]{0,80})/)?.[1]).toMatch(/^requireAdvisorPageUser\(\)/);
    expect(text).toContain("loadAdvisorStats");
  });
});
