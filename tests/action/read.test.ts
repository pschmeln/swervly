import { readFileSync } from "node:fs";
import path from "node:path";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { styleTags, type StyleProfile } from "@/features/action/style";

vi.mock("@/db", async () => {
  const memory = await import("./read-memory");
  return { db: memory.db };
});

const { getProjectChat, getProjectsForUsers, getSkillGapCounts, getStudentSkills } = await import(
  "@/features/action/read"
);
const { queriedTables, resetReadMemory, seedReadMemory } = await import("./read-memory");

const USER_A = "11111111-1111-4111-8111-111111111111";
const USER_B = "22222222-2222-4222-8222-222222222222";
const USER_EMPTY = "33333333-3333-4333-8333-333333333333";
const OCC_A = "occ:onet:17-2141.00";
const OCC_B = "occ:onet:15-1252.00";
const SKILL = "onet:2.A.1.e";
const SKILL_MET = "onet:2.A.1.a";
const SKILL_NEW = "onet:2.A.1.b";
const PLAN_OFF = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaa1";
const PLAN_ON = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaa2";
const PLAN_IDLE = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaa3";
const PLAN_LEGACY = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaa4";
const PLAN_B = "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbb1";

const savedProfile: StyleProfile = {
  version: 1,
  bands: null,
  settings: {
    spec: "open_ended",
    plan: "detailed_plan",
    share: "neutral",
    framing: "neutral",
    pacing: "neutral",
  },
  strongSkillIds: [],
  archetype: null,
};

function daysAgo(days: number): Date {
  return new Date(Date.now() - days * 24 * 60 * 60 * 1000);
}

const clock = { chatAt: new Date(0) };

function seed() {
  const startedAt = daysAgo(10);
  clock.chatAt = daysAgo(1);
  resetReadMemory();
  seedReadMemory("career_atlas_marks", [
    { userId: USER_A, nodeId: OCC_A, mark: "pursuing" },
    { userId: USER_B, nodeId: OCC_B, mark: "pursuing" },
  ]);
  seedReadMemory("action_skills", [
    { id: SKILL, name: "Mathematics", family: "Math" },
    { id: SKILL_MET, name: "Reading", family: "Reading" },
    { id: SKILL_NEW, name: "Science", family: "Science" },
  ]);
  seedReadMemory("occupation_skills", [
    { occupationId: OCC_A, skillId: SKILL, importance: 4, targetLevel: 5 },
    { occupationId: OCC_A, skillId: SKILL_MET, importance: 3, targetLevel: 5 },
    { occupationId: OCC_A, skillId: SKILL_NEW, importance: 2, targetLevel: 4 },
    { occupationId: OCC_B, skillId: SKILL, importance: 5, targetLevel: 5 },
  ]);
  // B is seeded after A. A missing user filter would keep B's rating.
  seedReadMemory("student_skills", [
    { userId: USER_A, skillId: SKILL, rating: 2, source: "self" },
    { userId: USER_A, skillId: SKILL_MET, rating: 5, source: "project" },
    { userId: USER_B, skillId: SKILL, rating: 1, source: "self" },
  ]);
  seedReadMemory("action_plans", [
    {
      id: PLAN_B,
      userId: USER_B,
      goalTitle: "B project",
      status: "active",
      kind: "skill_project",
      occupationId: OCC_B,
      targetSkillIds: [SKILL],
      hoursPerWeek: 3,
      totalWeeks: 4,
      budgetUsd: 10,
      styleProfile: null,
      adjustmentCount: 0,
      resumeBullets: null,
      startedAt: null,
      completedAt: null,
      createdAt: daysAgo(4),
      updatedAt: daysAgo(4),
    },
    {
      id: PLAN_OFF,
      userId: USER_A,
      goalTitle: "A off track",
      status: "active",
      kind: "skill_project",
      occupationId: OCC_A,
      targetSkillIds: [SKILL],
      hoursPerWeek: 5,
      totalWeeks: 4,
      budgetUsd: 50,
      styleProfile: savedProfile,
      adjustmentCount: 2,
      resumeBullets: ["Built a fixture"],
      startedAt,
      completedAt: null,
      createdAt: daysAgo(3),
      updatedAt: daysAgo(3),
    },
    {
      id: PLAN_ON,
      userId: USER_A,
      goalTitle: "A on track",
      status: "active",
      kind: "skill_project",
      occupationId: OCC_A,
      targetSkillIds: [],
      hoursPerWeek: 5,
      totalWeeks: 4,
      budgetUsd: 0,
      styleProfile: { settings: { spec: "open_ended" } },
      adjustmentCount: 0,
      resumeBullets: null,
      startedAt,
      completedAt: null,
      createdAt: daysAgo(2),
      updatedAt: daysAgo(2),
    },
    {
      id: PLAN_IDLE,
      userId: USER_A,
      goalTitle: "A not started",
      status: "draft",
      kind: "skill_project",
      occupationId: OCC_A,
      targetSkillIds: null,
      hoursPerWeek: null,
      totalWeeks: 4,
      budgetUsd: null,
      styleProfile: null,
      adjustmentCount: 0,
      resumeBullets: null,
      startedAt: null,
      completedAt: null,
      createdAt: daysAgo(1),
      updatedAt: daysAgo(1),
    },
    {
      id: PLAN_LEGACY,
      userId: USER_A,
      goalTitle: "A legacy",
      status: "active",
      kind: "legacy",
      occupationId: OCC_A,
      targetSkillIds: [SKILL],
      hoursPerWeek: 5,
      totalWeeks: 4,
      budgetUsd: 50,
      styleProfile: savedProfile,
      adjustmentCount: 9,
      resumeBullets: ["Should stay hidden"],
      startedAt,
      completedAt: null,
      createdAt: daysAgo(0.5),
      updatedAt: daysAgo(0.5),
    },
  ]);
  seedReadMemory("action_tasks", [
    { id: "task-off-1", planId: PLAN_OFF, userId: USER_A, status: "done", weekNumber: 1 },
    { id: "task-off-2", planId: PLAN_OFF, userId: USER_A, status: "todo", weekNumber: 2 },
    { id: "task-off-3", planId: PLAN_OFF, userId: USER_A, status: "todo", weekNumber: 3 },
    { id: "task-off-b", planId: PLAN_OFF, userId: USER_B, status: "done", weekNumber: 1 },
    { id: "task-on-1", planId: PLAN_ON, userId: USER_A, status: "done", weekNumber: 1 },
    { id: "task-on-2", planId: PLAN_ON, userId: USER_A, status: "todo", weekNumber: 2 },
    { id: "task-on-3", planId: PLAN_ON, userId: USER_A, status: "done", weekNumber: 3 },
    { id: "task-idle-1", planId: PLAN_IDLE, userId: USER_A, status: "todo", weekNumber: 1 },
    { id: "task-idle-2", planId: PLAN_IDLE, userId: USER_A, status: "todo", weekNumber: 2 },
    { id: "task-b", planId: PLAN_B, userId: USER_B, status: "done", weekNumber: 1 },
  ]);
  seedReadMemory("project_checkins", [
    {
      id: "check-off-1",
      planId: PLAN_OFF,
      userId: USER_A,
      weekNumber: 1,
      difficulty: "about_right",
      createdAt: daysAgo(2),
    },
    {
      id: "check-off-2",
      planId: PLAN_OFF,
      userId: USER_A,
      weekNumber: 2,
      difficulty: "too_hard",
      createdAt: daysAgo(3),
    },
    {
      id: "check-b",
      planId: PLAN_B,
      userId: USER_B,
      weekNumber: 1,
      difficulty: "too_easy",
      createdAt: daysAgo(1),
    },
  ]);
  seedReadMemory("project_chat_messages", [
    { id: "chat-a", planId: PLAN_OFF, userId: USER_A, role: "user", content: "hello from A", createdAt: clock.chatAt },
    { id: "chat-b", planId: PLAN_B, userId: USER_B, role: "user", content: "hello from B", createdAt: clock.chatAt },
  ]);
  seedReadMemory("service_feedback", [
    { id: "feedback-a", userId: USER_A, planId: PLAN_OFF, worked: "service-feedback-private-a" },
    { id: "feedback-b", userId: USER_B, planId: PLAN_B, worked: "service-feedback-private-b" },
  ]);
}

describe("action read", () => {
  beforeEach(() => {
    seed();
  });

  it("returns no skills or projects for a user with no rows", async () => {
    await expect(getStudentSkills(USER_EMPTY)).resolves.toEqual({ occupationId: null, skills: [] });
    await expect(getProjectsForUsers([USER_EMPTY])).resolves.toEqual([]);
    await expect(getProjectsForUsers([])).resolves.toEqual([]);
    await expect(getSkillGapCounts([USER_EMPTY])).resolves.toEqual([]);
    await expect(getSkillGapCounts([])).resolves.toEqual([]);
  });

  it("does not return a second user's skills, projects, or gaps", async () => {
    const skills = await getStudentSkills(USER_A);
    const math = skills.skills.find((skill) => skill.skillId === SKILL);
    expect(skills.occupationId).toBe(OCC_A);
    expect(math).toMatchObject({ rating: 2, importance: 4, targetLevel: 5, gap: 12, source: "self" });

    const other = await getStudentSkills(USER_B);
    expect(other.occupationId).toBe(OCC_B);
    expect(other.skills).toEqual([
      expect.objectContaining({ skillId: SKILL, name: "Mathematics", rating: 1, importance: 5, gap: 20 }),
    ]);

    const projects = await getProjectsForUsers([USER_A]);
    expect(projects.map((project) => project.title)).toEqual(["A off track", "A on track", "A not started"]);
    expect(JSON.stringify(projects)).not.toContain("B project");
    expect(JSON.stringify(projects)).not.toContain("A legacy");

    await expect(getSkillGapCounts([USER_A])).resolves.toEqual([
      { occupationId: OCC_A, skillId: SKILL, name: "Mathematics", studentsWithGap: 1, avgGap: 12 },
    ]);
    await expect(getSkillGapCounts([USER_B])).resolves.toEqual([
      { occupationId: OCC_B, skillId: SKILL, name: "Mathematics", studentsWithGap: 1, avgGap: 20 },
    ]);
    await expect(getSkillGapCounts([USER_A, USER_A])).resolves.toEqual([
      { occupationId: OCC_A, skillId: SKILL, name: "Mathematics", studentsWithGap: 1, avgGap: 12 },
    ]);
  });

  it("never selects service feedback", async () => {
    await getStudentSkills(USER_A);
    await getProjectsForUsers([USER_A, USER_B]);
    await getProjectChat(PLAN_OFF);
    await getSkillGapCounts([USER_A, USER_B]);
    const source = readFileSync(path.join(process.cwd(), "src/features/action/read.ts"), "utf8");
    expect(queriedTables()).not.toContain("service_feedback");
    expect(source).not.toMatch(/service_feedback|serviceFeedback/);
    expect(JSON.stringify(await getProjectsForUsers([USER_A, USER_B]))).not.toContain("service-feedback-private");
  });

  it("follows the week rule for onTrack and reads style tags from the saved profile", async () => {
    const projects = await getProjectsForUsers([USER_A]);
    const off = projects.find((project) => project.planId === PLAN_OFF);
    const on = projects.find((project) => project.planId === PLAN_ON);
    const idle = projects.find((project) => project.planId === PLAN_IDLE);
    expect(off).toMatchObject({
      currentWeek: 2,
      tasksDone: 1,
      tasksTotal: 3,
      onTrack: false,
      styleTags: styleTags(savedProfile),
      hoursPerWeek: 5,
      budgetUsd: 50,
      adjustments: 2,
      targetSkills: [{ skillId: SKILL, name: "Mathematics" }],
      lastDifficulty: "too_hard",
      status: "active",
      resumeBullets: ["Built a fixture"],
      occupationId: OCC_A,
    });
    expect(off?.styleTags).toEqual(["open-ended", "detailed-plan"]);
    // Week 3 is done and week 2 is still open. Done count matches the two tasks planned so far.
    expect(on).toMatchObject({
      currentWeek: 2,
      tasksDone: 2,
      tasksTotal: 3,
      onTrack: true,
      styleTags: [],
      lastDifficulty: null,
    });
    // No start date: nothing is planned yet, so open tasks do not put the project off track.
    expect(idle).toMatchObject({
      status: "draft",
      currentWeek: null,
      tasksDone: 0,
      tasksTotal: 2,
      onTrack: true,
      targetSkills: [],
    });
  });

  it("returns chat for that plan only", async () => {
    const chat = await getProjectChat(PLAN_OFF);
    expect(chat).toHaveLength(1);
    expect(chat[0]).toMatchObject({ role: "user", content: "hello from A" });
    expect(chat[0]?.createdAt).toBe(clock.chatAt.toISOString());
    const other = await getProjectChat(PLAN_B);
    expect(other.map((message) => message.content)).toEqual(["hello from B"]);
    await expect(getProjectChat("")).resolves.toEqual([]);
  });

  it("sorts skills and averages only positive gaps", async () => {
    const skills = await getStudentSkills(USER_A);
    expect(skills.skills.map((skill) => skill.name)).toEqual(["Mathematics", "Reading", "Science"]);
    expect(skills.skills.find((skill) => skill.skillId === SKILL_MET)).toMatchObject({
      rating: 5,
      gap: 0,
      source: "project",
    });
    expect(skills.skills.find((skill) => skill.skillId === SKILL_NEW)).toMatchObject({
      rating: null,
      gap: 0,
      source: null,
    });
    await expect(getSkillGapCounts([USER_B, USER_A])).resolves.toEqual([
      { occupationId: OCC_B, skillId: SKILL, name: "Mathematics", studentsWithGap: 1, avgGap: 20 },
      { occupationId: OCC_A, skillId: SKILL, name: "Mathematics", studentsWithGap: 1, avgGap: 12 },
    ]);
  });
});
