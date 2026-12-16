import { readFileSync } from "node:fs";
import { eq } from "drizzle-orm";
import { actionPlans } from "@/db/schema";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { chosenDirectionView } from "@/features/direction/chosen";
import { groupSkillsByFamily, setupResume, skillsComplete, timeframeTotal } from "@/features/action/setup-rules";

vi.mock("server-only", () => ({}));

vi.mock("@/db", async () => {
  const memory = await import("../review/memory-db");
  return { db: memory.db };
});

const mocks = vi.hoisted(() => ({
  user: { id: "22222222-2222-4222-8222-222222222222", onboardedAt: new Date("2026-01-01T00:00:00.000Z") },
}));

vi.mock("@/lib/auth", () => ({
  apiOnboardedUser: async () => mocks.user,
}));

const { exportActionData } = await import("@/features/action/server");
const { occupationIdForDirection, skillsForDirection } = await import("@/features/action/setup");
const { loadPlanSetup, saveSetupDirection, saveSetupRatings, saveSetupTimeframe } = await import(
  "@/features/action/setup-server"
);
const { GET } = await import("@/app/api/action/setup/route");
const { POST: postDirection } = await import("@/app/api/action/setup/direction/route");
const { POST: postTimeframe } = await import("@/app/api/action/setup/timeframe/route");
const { POST: postRatings } = await import("@/app/api/action/setup/ratings/route");
const { db, memoryRows, resetMemory, seedMemory } = await import("../review/memory-db");

const USER_A = "11111111-1111-4111-8111-111111111111";
const USER_B = "22222222-2222-4222-8222-222222222222";
const MECH = "occ:onet:17-2141.00";
const SPEC = "spec:test-validation";
const PLAN_A = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaa1";
const ACTIVE_B = "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbb1";
/** A skill on the Mechanical Engineers direction list that USER_A has rated (never shown to USER_B). */
const SHARED_SKILL = skillsForDirection(MECH)[0]!.skillId;

function call(
  handler: (req: Request, ctx: { params: Promise<Record<string, string | string[]>> }) => Promise<Response>,
  method: string,
  body?: unknown,
) {
  return handler(
    new Request("http://localhost/api/action/setup", {
      method,
      headers: { accept: "application/json", "content-type": "application/json" },
      body: body === undefined ? undefined : JSON.stringify(body),
    }),
    { params: Promise.resolve({}) },
  );
}

function pursuing(userId: string, nodeId: string) {
  seedMemory("career_atlas_marks", [{ userId, nodeId, mark: "pursuing" }]);
}

describe("setup rules", () => {
  it("formats the timeframe total and blocks an unrated skill", () => {
    expect(timeframeTotal(6, 8, 50)).toBe("≈ 48 hours over 8 weeks, up to $50.");
    expect(skillsComplete([{ rating: 1 }, { rating: null }])).toBe(false);
    expect(skillsComplete([])).toBe(false);
    expect(skillsComplete([{ rating: 5 }, { rating: 2 }])).toBe(true);
    expect(
      setupResume({
        hasDirection: true,
        draftGoalNodeId: MECH,
        directionNodeId: MECH,
        timeframeSaved: true,
        skills: [{ rating: 3 }, { rating: null }],
      }).step,
    ).toBe(3);
    const grouped = groupSkillsByFamily([
      { skillId: "onet:1", name: "Writing", family: "Reading, writing and math", description: "Write.", rating: null },
      { skillId: "onet:2", name: "Science", family: "Math and science", description: "Science.", rating: 2 },
      { skillId: "onet:3", name: "Reading", family: "Reading, writing and math", description: "Read.", rating: 1 },
    ]);
    expect(grouped.map((group) => group.family)).toEqual(["Reading, writing and math", "Math and science"]);
    expect(grouped[0]?.skills.map((skill) => skill.name)).toEqual(["Writing", "Reading"]);
  });

  it("uses the specialization's primary occupation for skills", () => {
    expect(occupationIdForDirection(MECH)).toBe(MECH);
    expect(occupationIdForDirection(SPEC)).toBe("occ:onet:17-2112.02");
  });
});

describe("My plan setup", () => {
  beforeEach(() => {
    resetMemory();
    mocks.user = { id: USER_B, onboardedAt: new Date("2026-01-01T00:00:00.000Z") };
    pursuing(USER_A, MECH);
    pursuing(USER_B, MECH);
    seedMemory("student_skills", [
      { userId: USER_A, skillId: SHARED_SKILL, rating: 2, source: "project", updatedAt: new Date("2026-04-01T00:00:00.000Z") },
    ]);
    seedMemory("action_plans", [
      {
        id: PLAN_A,
        userId: USER_A,
        status: "draft",
        goalNodeId: MECH,
        goalTitle: "secret-plan-a",
        goalLevel: "occupation",
        goalSource: "atlas_pursuing",
        draftSource: "template_v1",
        kind: "skill_project",
        hoursPerWeek: 4,
        totalWeeks: 4,
        budgetUsd: 0,
      },
      {
        id: ACTIVE_B,
        userId: USER_B,
        status: "active",
        goalNodeId: MECH,
        goalTitle: "kept-active",
        goalLevel: "occupation",
        goalSource: "atlas_pursuing",
        draftSource: "template_v1",
        kind: "legacy",
      },
    ]);
    seedMemory("action_skills", [
      { id: SHARED_SKILL, name: "Keep this name", family: "Math", description: "kept", source: "onet" },
    ]);
  });

  it("saves a draft after each step and resumes it", async () => {
    const direction = await saveSetupDirection(USER_B);
    expect(direction.direction?.title).toBe(chosenDirectionView(MECH)?.title);
    expect(direction.resumeStep).toBe(2);
    expect(direction.finished).toBe(false);

    await saveSetupDirection(USER_B);
    const drafts = memoryRows("action_plans").filter((row) => row.userId === USER_B && row.status === "draft");
    expect(drafts).toHaveLength(1);
    expect(memoryRows("action_plans").find((row) => row.id === ACTIVE_B)?.goalTitle).toBe("kept-active");

    const first = direction.skills[0];
    expect(first).toBeTruthy();
    await saveSetupTimeframe(USER_B, { hoursPerWeek: 6, totalWeeks: 8, budgetUsd: 50 });
    const partial = await saveSetupRatings(USER_B, { ratings: [{ skillId: first!.skillId, rating: 4 }] });
    expect(partial.resumeStep).toBe(3);
    expect(partial.finished).toBe(false);
    expect(partial.draft).toMatchObject({ hoursPerWeek: 6, totalWeeks: 8, budgetUsd: 50, goalNodeId: MECH });
    expect(partial.skills.find((skill) => skill.skillId === first!.skillId)?.rating).toBe(4);

    const resumed = await loadPlanSetup(USER_B);
    expect(resumed.resumeStep).toBe(3);
    expect(resumed.draft?.hoursPerWeek).toBe(6);
    expect(resumed.skills.find((skill) => skill.skillId === first!.skillId)?.rating).toBe(4);
    expect(JSON.stringify(resumed)).not.toContain("serviceFeedback");
    expect(JSON.stringify(resumed)).not.toContain("secret-plan-a");
  });

  it("an old-style active plan doesn't hide Generate; an active skill project does", async () => {
    const started = await saveSetupDirection(USER_B);
    await saveSetupTimeframe(USER_B, { hoursPerWeek: 6, totalWeeks: 8, budgetUsd: 0 });
    const done = await saveSetupRatings(USER_B, {
      ratings: started.skills.map((skill) => ({ skillId: skill.skillId, rating: 2 as const })),
      finish: true,
    });
    // USER_B's active plan (ACTIVE_B) is a legacy plan: it still shows as "Current plan".
    expect(done).toMatchObject({ finished: true, hasActivePlan: true, hasActiveProject: false });
    expect(done.draft).not.toBeNull();

    await db.update(actionPlans).set({ kind: "skill_project" }).where(eq(actionPlans.id, ACTIVE_B));
    expect(await loadPlanSetup(USER_B)).toMatchObject({ hasActivePlan: true, hasActiveProject: true });

    // Another student's active project never counts for this one.
    await db.update(actionPlans).set({ userId: USER_A }).where(eq(actionPlans.id, ACTIVE_B));
    expect(await loadPlanSetup(USER_B)).toMatchObject({ hasActivePlan: false, hasActiveProject: false });
  });

  it("the ratings route accepts direction skill ids (sk:…) and saves them", async () => {
    await saveSetupDirection(USER_B);
    await saveSetupTimeframe(USER_B, { hoursPerWeek: 6, totalWeeks: 8, budgetUsd: 50 });
    const skills = skillsForDirection(MECH);
    const response = await call(postRatings, "POST", {
      ratings: skills.map((skill) => ({ skillId: skill.skillId, rating: 3 })),
      finish: true,
    });
    expect(response.status).toBe(200);
    expect(skills[0]!.skillId).toMatch(/^sk:/);
    const saved = memoryRows("student_skills").filter((row) => row.userId === USER_B);
    expect(saved.map((row) => row.skillId).sort()).toEqual(skills.map((skill) => skill.skillId).sort());
    const bad = await call(postRatings, "POST", { ratings: [{ skillId: "sk:Not Valid", rating: 3 }] });
    expect(bad.status).toBe(400);
  });

  it("accepts a budget up to $500 and refuses $501", async () => {
    await saveSetupDirection(USER_B);
    const ok500 = await call(postTimeframe, "POST", { hoursPerWeek: 6, totalWeeks: 8, budgetUsd: 500 });
    expect(ok500.status).toBe(200);
    expect(memoryRows("action_plans").find((row) => row.userId === USER_B && row.status === "draft")?.budgetUsd).toBe(500);
    const over = await call(postTimeframe, "POST", { hoursPerWeek: 6, totalWeeks: 8, budgetUsd: 501 });
    expect(over.status).toBe(400);
    // The database allows the same range (0017).
    const schema = readFileSync("src/db/schema.ts", "utf8");
    expect(schema).toContain("between 0 and 500)`),");
    expect(readFileSync("drizzle/0017_budget_500.sql", "utf8")).toContain("between 0 and 500");
  });

  it("refuses to finish while a skill is unrated, then exports only this student's ratings", async () => {
    const started = await saveSetupDirection(USER_B);
    await saveSetupTimeframe(USER_B, { hoursPerWeek: 6, totalWeeks: 8, budgetUsd: 0 });
    const [first, ...rest] = started.skills;
    expect(rest.length).toBeGreaterThan(0);
    const before = memoryRows("student_skills").filter((row) => row.userId === USER_B);

    await expect(
      saveSetupRatings(USER_B, { ratings: [{ skillId: first!.skillId, rating: 3 }], finish: true }),
    ).rejects.toMatchObject({ code: "skills_unrated" });
    expect(memoryRows("student_skills").filter((row) => row.userId === USER_B)).toEqual(before);

    const done = await saveSetupRatings(USER_B, {
      ratings: started.skills.map((skill) => ({ skillId: skill.skillId, rating: 3 as const })),
      finish: true,
    });
    expect(done.finished).toBe(true);
    expect(done.skills.every((skill) => skill.rating === 3)).toBe(true);

    const exported = await exportActionData(USER_B);
    expect(exported.studentSkills.map((row) => row.userId).every((id) => id === USER_B)).toBe(true);
    expect(exported.studentSkills.map((row) => row.skillId).sort()).toEqual(started.skills.map((skill) => skill.skillId).sort());
    expect(exported.studentSkills.every((row) => row.source === "self" && row.rating === 3)).toBe(true);
    expect(JSON.stringify(exported.studentSkills)).not.toContain(USER_A);

    const other = await exportActionData(USER_A);
    expect(other.studentSkills.map((row) => row.skillId)).toEqual([SHARED_SKILL]);
    expect(other.studentSkills[0]).toMatchObject({ userId: USER_A, rating: 2, source: "project" });
    expect(other.plans.map((row) => row.goalTitle)).toEqual(["secret-plan-a"]);
    expect(memoryRows("action_skills").find((row) => row.id === SHARED_SKILL)?.name).toBe("Keep this name");
  });

  it("does not return the other student's setup from the route", async () => {
    const response = await call(GET, "GET");
    expect(response.status).toBe(200);
    const body = await response.json();
    expect(body.data.direction.title).toBe(chosenDirectionView(MECH)?.title);
    expect(JSON.stringify(body)).not.toContain("secret-plan-a");
    expect(JSON.stringify(body)).not.toContain(USER_A);
    expect(body.data.skills.find((skill: { skillId: string }) => skill.skillId === SHARED_SKILL).rating).toBeNull();
  });

  it("rejects a user id in the body and an unknown skill", async () => {
    const timeframe = await call(postTimeframe, "POST", {
      userId: USER_A,
      hoursPerWeek: 6,
      totalWeeks: 8,
      budgetUsd: 50,
    });
    expect(timeframe.status).toBe(400);

    const direction = await call(postDirection, "POST", { nodeId: "occ:onet:15-1252.00" });
    expect(direction.status).toBe(400);

    await saveSetupDirection(USER_B);
    const ratings = await call(postRatings, "POST", {
      ratings: [{ skillId: SHARED_SKILL, rating: 1 }],
      finish: true,
      userId: USER_A,
    });
    expect(ratings.status).toBe(400);
    expect(memoryRows("student_skills").find((row) => row.userId === USER_A)).toMatchObject({ rating: 2, source: "project" });
  });

  it("stores a specialization draft against its primary occupation", async () => {
    resetMemory();
    pursuing(USER_B, SPEC);
    const saved = await saveSetupDirection(USER_B);
    expect(saved.direction).toMatchObject({ title: chosenDirectionView(SPEC)?.title, level: "specialization" });
    const draft = memoryRows("action_plans").find((row) => row.userId === USER_B && row.status === "draft");
    expect(draft).toMatchObject({
      goalNodeId: SPEC,
      goalTitle: "Test and validation",
      occupationId: "occ:onet:17-2112.02",
      kind: "skill_project",
    });
    expect(saved.skills.length).toBeGreaterThan(0);
  });

  it("leaves existing rows in place when a setup table is missing", async () => {
    const beforeSkills = memoryRows("student_skills");
    const beforePlans = memoryRows("action_plans");
    const missing = Object.assign(new Error('relation "action_plans" does not exist'), { code: "42P01" });
    const select = db.select.bind(db);
    let seen = 0;
    vi.spyOn(db, "select").mockImplementation((fields?: Record<string, unknown>) => {
      seen += 1;
      if (seen === 1) return select(fields);
      throw missing;
    });
    try {
      await expect(saveSetupDirection(USER_B)).rejects.toMatchObject({ code: "action_unavailable" });
      seen = 0;
      await expect(loadPlanSetup(USER_B)).resolves.toMatchObject({ available: false, skills: [] });
    } finally {
      vi.mocked(db.select).mockRestore();
    }
    expect(memoryRows("student_skills")).toEqual(beforeSkills);
    expect(memoryRows("action_plans")).toEqual(beforePlans);
  });

  it("treats a missing 0016 column as setup unavailable and does not throw", async () => {
    const beforeSkills = memoryRows("student_skills");
    const beforePlans = memoryRows("action_plans");
    const missing = Object.assign(
      new Error('column "hours_per_week" of relation "action_plans" does not exist'),
      { code: "42703" },
    );
    const select = db.select.bind(db);
    let seen = 0;
    vi.spyOn(db, "select").mockImplementation((fields?: Record<string, unknown>) => {
      seen += 1;
      if (seen === 1) return select(fields);
      throw missing;
    });
    try {
      await expect(loadPlanSetup(USER_B)).resolves.toMatchObject({ available: false, skills: [] });
      seen = 0;
      await expect(saveSetupDirection(USER_B)).rejects.toMatchObject({ status: 503, code: "action_unavailable" });
      seen = 0;
      await expect(saveSetupRatings(USER_B, { ratings: [] })).rejects.toMatchObject({
        status: 503,
        code: "action_unavailable",
      });
    } finally {
      vi.mocked(db.select).mockRestore();
    }
    vi.spyOn(db, "select").mockImplementation(() => {
      throw missing;
    });
    try {
      await expect(saveSetupTimeframe(USER_B, { hoursPerWeek: 6, totalWeeks: 8, budgetUsd: 50 })).rejects.toMatchObject({
        status: 503,
        code: "action_unavailable",
      });
    } finally {
      vi.mocked(db.select).mockRestore();
    }
    expect(memoryRows("student_skills")).toEqual(beforeSkills);
    expect(memoryRows("action_plans")).toEqual(beforePlans);
  });

  it("still throws from setup and export when an older action_plans column is missing", async () => {
    const missing = Object.assign(new Error('column "goal_title" of relation "action_plans" does not exist'), {
      code: "42703",
    });
    const select = db.select.bind(db);
    let seen = 0;
    vi.spyOn(db, "select").mockImplementation((fields?: Record<string, unknown>) => {
      seen += 1;
      if (seen === 1) return select(fields);
      throw missing;
    });
    try {
      await expect(loadPlanSetup(USER_B)).rejects.toThrow(/goal_title/);
    } finally {
      vi.mocked(db.select).mockRestore();
    }
    vi.spyOn(db, "batch").mockRejectedValueOnce(missing);
    try {
      await expect(exportActionData(USER_B)).rejects.toThrow(/goal_title/);
    } finally {
      vi.mocked(db.batch).mockRestore();
    }
  });

  it("the action page still contains ActionDashboard", () => {
    const text = readFileSync("src/app/(app)/action/page.tsx", "utf8");
    expect(text).toContain("ActionDashboard");
    expect(text).toContain("<PlanSetup");
    // The old dashboard is only the fallback when setup can't load (no 0016).
    expect(text).toContain("const showDashboard = setup?.available !== true && weekly == null;");
    // Only an active skill project hides Generate; a legacy plan is archived on accept.
    expect(text).toContain("setup.finished && !setup.hasActiveProject && setup.draft");
    expect(text).not.toContain("!setup.hasActivePlan");
    // Generate is the last section on the page.
    expect(text.indexOf("<ProjectGenerate")).toBeGreaterThan(text.indexOf("<ActionDashboard"));
    expect(text.indexOf("<ProjectGenerate")).toBeGreaterThan(text.indexOf("<ProjectFinish"));
  });

  it("keeps saved plans in the export when a 0016 table is missing", async () => {
    const plan = { id: ACTIVE_B, userId: USER_B, goalTitle: "kept-active" };
    vi.spyOn(db, "batch")
      .mockResolvedValueOnce([[plan], [], []])
      .mockRejectedValueOnce(new Error('relation "student_skills" does not exist'));
    try {
      const exported = await exportActionData(USER_B);
      expect(exported.plans).toEqual([plan]);
      expect(exported.studentSkills).toEqual([]);
      expect(exported.tasks).toEqual([]);
    } finally {
      vi.mocked(db.batch).mockRestore();
    }
    expect(memoryRows("action_plans").find((row) => row.id === PLAN_A)?.goalTitle).toBe("secret-plan-a");
  });
});
