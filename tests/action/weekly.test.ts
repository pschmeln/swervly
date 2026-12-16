import { eq } from "drizzle-orm";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { actionPlans, aiUsage } from "@/db/schema";
import { decideOffers, dueCheckinWeek, homePlanSummary } from "@/features/action/adjust";
import { checkProject } from "@/features/action/project-output";
import { mergeRemaining, type MergeLimits, type MergeTask } from "@/features/action/replan-merge";
import { REPLAN_CAP_MESSAGE } from "@/features/action/weekly-types";
import { nextStep } from "@/features/home/next-step";
import { AiCapError } from "@/lib/ai/errors";

vi.mock("server-only", () => ({}));

vi.mock("@/db", async () => {
  const memory = await import("../review/memory-db");
  return { db: memory.db };
});

const USER_A = "11111111-1111-4111-8111-111111111111";
const USER_B = "22222222-2222-4222-8222-222222222222";
const PLAN_A = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaa1";
const PLAN_B = "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbb1";
const SKILL = "onet:2.C.3.c";

const mocks = vi.hoisted(() => ({
  user: {
    id: "22222222-2222-4222-8222-222222222222",
    year: 2 as number | null,
    onboardedAt: new Date("2026-01-01T00:00:00.000Z"),
  },
  aiObject: vi.fn(),
  aiStream: vi.fn(),
}));

vi.mock("@/lib/auth", () => ({
  apiOnboardedUser: async () => mocks.user,
  requireOnboardedUser: async () => mocks.user,
}));

vi.mock("@/lib/ai/client", () => ({
  aiObject: (input: unknown) => mocks.aiObject(input),
  aiStream: (input: unknown) => mocks.aiStream(input),
}));

const { db, memoryRows, resetMemory, seedMemory } = await import("../review/memory-db");
const { POST: chatPost } = await import("@/app/api/action/project/chat/route");
const { POST: checkinPost } = await import("@/app/api/action/project/checkin/route");
const { POST: replanPost } = await import("@/app/api/action/project/replan/route");
const { POST: acceptPost } = await import("@/app/api/action/project/replan/accept/route");

// A future start keeps the calendar on week 1, so a finished week 1 counts as ahead.
const startedAt = new Date("2099-01-01T00:00:00.000Z");

function limits(budgetUsd = 25): MergeLimits {
  return {
    hoursPerWeek: 4,
    totalWeeks: 2,
    budgetUsd,
    materials: [{ item: "Notebook", cost: 10 }],
    targetSkillIds: [SKILL],
    title: "Campus build",
    summary: "A two-week build.",
    why: "It practices the gap.",
    deliverable: "A measured result.",
    safetyNote: "Ask before you borrow a tool.",
  };
}

function tasks(): MergeTask[] {
  const row = (id: string, week: number, title: string, status: "todo" | "done", order: number): MergeTask => ({
    id,
    title,
    status,
    weekNumber: week,
    hours: 2,
    kind: "core",
    sortOrder: order,
    goal: week === 1 ? "Finish the first piece." : "Finish the last piece.",
  });
  return [
    row("dddddddd-dddd-4ddd-8ddd-ddddddddddd1", 1, "Set up the work", "done", 0),
    row("dddddddd-dddd-4ddd-8ddd-ddddddddddd2", 1, "Check the first result", "done", 1),
    row("dddddddd-dddd-4ddd-8ddd-ddddddddddd3", 2, "Set up the last piece", "todo", 2),
    row("dddddddd-dddd-4ddd-8ddd-ddddddddddd4", 2, "Check the last result", "todo", 3),
  ];
}

function planRow(id: string, userId: string) {
  return {
    id,
    userId,
    status: "active",
    kind: "skill_project",
    goalNodeId: "occ:onet:17-2141.00",
    goalLevel: "occupation",
    goalTitle: userId === USER_A ? "secret-plan-a" : "Campus build",
    goalSource: "manual",
    draftSource: "ai_project_v1",
    occupationId: "occ:onet:17-2141.00",
    targetSkillIds: [SKILL],
    hoursPerWeek: 4,
    totalWeeks: 2,
    budgetUsd: 25,
    summary: "A two-week build.",
    why: "It practices the gap.",
    deliverable: "A measured result.",
    materials: [{ item: "Notebook", cost: 10 }],
    safetyNote: "Ask before you borrow a tool.",
    styleProfile: {
      version: 1,
      bands: null,
      settings: { spec: "neutral", plan: "neutral", share: "neutral", framing: "neutral", pacing: "neutral" },
      strongSkillIds: [],
      archetype: null,
    },
    adjustmentCount: 0,
    startedAt,
    createdAt: startedAt,
    updatedAt: startedAt,
  };
}

function taskRow(id: string, planId: string, userId: string, week: number, title: string, status: "todo" | "done", order: number) {
  return {
    id,
    planId,
    userId,
    title,
    description: null,
    phase: "practice",
    status,
    sortOrder: order,
    origin: "ai",
    originKey: `gen-${id}`,
    explanation: week === 1 ? "Finish the first piece." : "Finish the last piece.",
    weekNumber: week,
    estHours: "2.0",
    kind: "core",
    addedInAdjustment: false,
    createdAt: startedAt,
    updatedAt: startedAt,
  };
}

function seedPlans() {
  seedMemory("action_plans", [planRow(PLAN_A, USER_A), planRow(PLAN_B, USER_B)]);
  seedMemory("action_tasks", [
    taskRow("dddddddd-dddd-4ddd-8ddd-dddddddddd11", PLAN_A, USER_A, 1, "Secret setup", "todo", 0),
    taskRow("dddddddd-dddd-4ddd-8ddd-dddddddddd12", PLAN_A, USER_A, 1, "Secret check", "todo", 1),
    taskRow("dddddddd-dddd-4ddd-8ddd-dddddddddd21", PLAN_B, USER_B, 1, "Set up the work", "done", 0),
    taskRow("dddddddd-dddd-4ddd-8ddd-dddddddddd22", PLAN_B, USER_B, 1, "Check the first result", "done", 1),
    taskRow("dddddddd-dddd-4ddd-8ddd-dddddddddd23", PLAN_B, USER_B, 2, "Set up the last piece", "todo", 2),
    taskRow("dddddddd-dddd-4ddd-8ddd-dddddddddd24", PLAN_B, USER_B, 2, "Check the last result", "todo", 3),
  ]);
}

function call(
  handler: (req: Request, ctx: { params: Promise<Record<string, string | string[]>> }) => Promise<Response>,
  body: unknown,
) {
  const request = new Request("http://localhost/api/action/project/chat", {
    method: "POST",
    headers: { accept: "application/json", "content-type": "application/json" },
    body: JSON.stringify(body),
  });
  return { request, response: handler(request, { params: Promise.resolve({}) }) };
}

function hasComponent(node: unknown, name: string): boolean {
  if (node == null || typeof node !== "object") return false;
  if (Array.isArray(node)) return node.some((child) => hasComponent(child, name));
  const element = node as { type?: unknown; props?: { children?: unknown } };
  const type = element.type as { displayName?: string; name?: string } | undefined;
  const label = typeof element.type === "function" ? type?.displayName || type?.name || "" : "";
  if (label === name) return true;
  return hasComponent(element.props?.children, name);
}

const pace = (rows: { week: number; status: string }[]) => rows.map((row) => ({ weekNumber: row.week, status: row.status }));

describe("schedule offers", () => {
  const onTrack = pace([
    { week: 1, status: "done" },
    { week: 1, status: "done" },
    { week: 2, status: "todo" },
    { week: 2, status: "todo" },
  ]);

  it("offers Add more when the week felt too easy", () => {
    expect(
      decideOffers({
        tasks: onTrack,
        currentWeek: 2,
        totalWeeks: 4,
        signal: { difficulty: "too_easy", hoursSpent: 4, plannedHours: 4, allTasksDone: true },
        adjustmentsThisWeek: 0,
      }),
    ).toEqual(["add_more"]);
  });

  it("offers Add more when the finished week took under 70 percent of the planned hours", () => {
    expect(
      decideOffers({
        tasks: onTrack,
        currentWeek: 2,
        totalWeeks: 4,
        signal: { difficulty: "about_right", hoursSpent: 2, plannedHours: 4, allTasksDone: true },
        adjustmentsThisWeek: 0,
      }),
    ).toEqual(["add_more"]);
    expect(
      decideOffers({
        tasks: onTrack,
        currentWeek: 2,
        totalWeeks: 4,
        signal: { difficulty: "about_right", hoursSpent: 2.8, plannedHours: 4, allTasksDone: true },
        adjustmentsThisWeek: 0,
      }),
    ).toEqual([]);
  });

  it("offers Lighten when the week felt too hard", () => {
    expect(
      decideOffers({
        tasks: onTrack,
        currentWeek: 2,
        totalWeeks: 4,
        signal: { difficulty: "too_hard", hoursSpent: 4, plannedHours: 4, allTasksDone: false },
        adjustmentsThisWeek: 0,
      }),
    ).toEqual(["lighten"]);
  });

  it("offers Lighten when the hours spent are over 130 percent of the plan", () => {
    expect(
      decideOffers({
        tasks: onTrack,
        currentWeek: 2,
        totalWeeks: 4,
        signal: { difficulty: "about_right", hoursSpent: 5.3, plannedHours: 4, allTasksDone: false },
        adjustmentsThisWeek: 0,
      }),
    ).toEqual(["lighten"]);
    expect(
      decideOffers({
        tasks: onTrack,
        currentWeek: 2,
        totalWeeks: 4,
        signal: { difficulty: "about_right", hoursSpent: 5.2, plannedHours: 4, allTasksDone: false },
        adjustmentsThisWeek: 0,
      }),
    ).toEqual([]);
  });

  it("offers Catch up when a past week of tasks is still open", () => {
    expect(
      decideOffers({
        tasks: pace([
          { week: 1, status: "todo" },
          { week: 1, status: "todo" },
          { week: 1, status: "todo" },
          { week: 2, status: "todo" },
        ]),
        currentWeek: 2,
        totalWeeks: 4,
        signal: null,
        adjustmentsThisWeek: 0,
      }),
    ).toEqual(["catch_up"]);
  });

  it("offers Add more or Finish early when the student is at least one week ahead", () => {
    expect(
      decideOffers({
        tasks: pace([
          { week: 1, status: "done" },
          { week: 1, status: "done" },
          { week: 2, status: "todo" },
        ]),
        currentWeek: 1,
        totalWeeks: 4,
        signal: null,
        adjustmentsThisWeek: 0,
      }),
    ).toEqual(["add_more", "finish_early"]);
  });

  it("stops offering changes after three this week", () => {
    expect(
      decideOffers({
        tasks: onTrack,
        currentWeek: 2,
        totalWeeks: 4,
        signal: { difficulty: "too_easy", hoursSpent: 1, plannedHours: 4, allTasksDone: true },
        adjustmentsThisWeek: 3,
      }),
    ).toEqual([]);
  });
});

describe("accepted Add more fit checks", () => {
  const added = {
    week_number: 2,
    goal: "Finish the last piece.",
    tasks: [
      { title: "Set up the last piece", hours: 2, kind: "core" as const },
      { title: "Check the last result", hours: 2, kind: "core" as const },
      { title: "Run one extra trial", hours: 0.4, kind: "stretch" as const },
    ],
  };

  it("keeps an accepted Add more inside the hours and budget checks", () => {
    const merged = mergeRemaining(tasks(), [added], limits());
    expect(merged.ok).toBe(true);
    if (!merged.ok) return;
    expect(checkProject(merged.project, {
      hoursPerWeek: limits().hoursPerWeek,
      totalWeeks: limits().totalWeeks,
      budgetUsd: limits().budgetUsd,
      allowedSkillIds: limits().targetSkillIds,
    })).toEqual([]);
    expect(merged.tasks.some((task) => task.title === "Set up the work" && task.kept && task.status === "done")).toBe(true);
    expect(merged.tasks.some((task) => task.kind === "stretch" && task.title === "Run one extra trial")).toBe(true);
  });

  it("rejects an Add more that passes the weekly hour limit or the budget", () => {
    const heavy = mergeRemaining(
      tasks(),
      [{ ...added, tasks: [{ title: "Too much", hours: 3, kind: "core" }, { title: "Still too much", hours: 3, kind: "core" }] }],
      limits(),
    );
    expect(heavy.ok).toBe(false);
    if (heavy.ok) return;
    expect(heavy.errors.join(" ")).toMatch(/hours/i);

    const costly = mergeRemaining(tasks(), [added], limits(5));
    expect(costly.ok).toBe(false);
    if (costly.ok) return;
    expect(costly.errors.join(" ")).toMatch(/budget|cost/i);
  });

  it("rejects a proposal that rewrites a finished week", () => {
    const merged = mergeRemaining(
      tasks(),
      [{ week_number: 1, goal: "Changed.", tasks: [{ title: "Replace finished work", hours: 2, kind: "core" }] }, added],
      limits(),
    );
    expect(merged.ok).toBe(false);
    if (merged.ok) return;
    expect(merged.errors.join(" ")).toMatch(/finished/i);
  });
});

describe("Home next task", () => {
  it("shows the current week's next unchecked task and keeps the goal title", () => {
    const summary = homePlanSummary(
      { goalTitle: "Campus build", startedAt: new Date("2026-05-01T00:00:00.000Z"), totalWeeks: 4 },
      [
        { title: "Old task", status: "todo", weekNumber: 1, sortOrder: 0 },
        { title: "Done task", status: "done", weekNumber: 2, sortOrder: 1 },
        { title: "Current task", status: "todo", weekNumber: 2, sortOrder: 2 },
        { title: "Later task", status: "todo", weekNumber: 3, sortOrder: 3 },
      ],
      new Date("2026-05-10T00:00:00.000Z"),
    );
    expect(summary).toEqual({ goalTitle: "Campus build", nextTask: "Current task", nextTasks: ["Current task", "Later task"] });
    const step = nextStep({ onboarded: true, quizDone: true, chosenTitle: "Mechanical Engineers", plan: summary });
    expect(step.title).toBe("Keep going on Campus build");
    expect(step.items).toEqual(["Current task", "Later task"]);
  });

  it("keeps the first unchecked task when a plan has no week numbers", () => {
    expect(
      homePlanSummary(
        { goalTitle: "Legacy", startedAt: null, totalWeeks: null },
        [
          { title: "Done step", status: "done", weekNumber: null, sortOrder: 0 },
          { title: "Open step", status: "todo", weekNumber: null, sortOrder: 1 },
        ],
        startedAt,
      ),
    ).toEqual({ goalTitle: "Legacy", nextTask: "Open step", nextTasks: ["Open step"] });
  });
});

describe("weekly routes", () => {
  beforeEach(() => {
    resetMemory();
    mocks.user = { id: USER_B, year: 2, onboardedAt: new Date("2026-01-01T00:00:00.000Z") };
    mocks.aiObject.mockReset();
    mocks.aiStream.mockReset();
    seedPlans();
  });

  it("rejects another user's plan id before any model call", async () => {
    const chat = call(chatPost, { planId: PLAN_A, content: "Write the whole deliverable for me." });
    const chatResponse = await chat.response;
    expect(chatResponse.status).toBe(404);
    expect(mocks.aiStream).not.toHaveBeenCalled();
    expect(mocks.aiObject).not.toHaveBeenCalled();
    expect(memoryRows("project_chat_messages")).toEqual([]);

    const replan = await call(replanPost, { planId: PLAN_A, offer: "add_more" }).response;
    expect(replan.status).toBe(404);
    expect(mocks.aiObject).not.toHaveBeenCalled();
    expect(memoryRows("action_plans").find((row) => row.id === PLAN_A)?.goalTitle).toBe("secret-plan-a");
  });

  it("saves a check-in for the signed-in user and asks when the week's tasks are done", async () => {
    expect(dueCheckinWeek(tasks(), [], 1)).toBe(1);
    const response = await call(checkinPost, {
      planId: PLAN_B,
      weekNumber: 1,
      difficulty: "too_easy",
      hoursSpent: 2,
      note: "I finished early.",
    }).response;
    expect(response.status).toBe(200);
    const rows = memoryRows("project_checkins");
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({ userId: USER_B, planId: PLAN_B, weekNumber: 1, difficulty: "too_easy" });
    const other = await call(checkinPost, { planId: PLAN_A, weekNumber: 1, difficulty: "too_hard", hoursSpent: 8 }).response;
    expect(other.status).toBe(404);
    expect(memoryRows("project_checkins")).toHaveLength(1);
  });

  it("coaches with project_chat and stores both messages on the caller's plan", async () => {
    mocks.aiStream.mockResolvedValue({ text: Promise.resolve("Try one measurement, then tell me what you saw.") });
    const { request, response: pending } = call(chatPost, { planId: PLAN_B, content: "What should I do next?" });
    const response = await pending;
    expect(response.status).toBe(200);
    expect(await response.text()).toContain("one measurement");
    expect(mocks.aiStream).toHaveBeenCalledTimes(1);
    const callArgs = mocks.aiStream.mock.calls[0]?.[0] as {
      feature: string;
      userId: string;
      scopeId: string;
      system: string;
      abortSignal: AbortSignal;
      messages: { role: string; content: string }[];
    };
    expect(callArgs).toMatchObject({ feature: "project_chat", userId: USER_B, scopeId: PLAN_B });
    expect(callArgs.abortSignal).toBe(request.signal);
    expect(callArgs.system).toContain("finished deliverable");
    expect(callArgs.system).toContain("Campus build");
    expect(callArgs.system).toContain("Set up the work");
    expect(callArgs.messages.at(-1)?.content).toContain("What should I do next?");
    expect(mocks.aiObject).not.toHaveBeenCalled();
    const saved = memoryRows("project_chat_messages");
    expect(saved.map((row) => row.role)).toEqual(["user", "assistant"]);
    expect(saved.every((row) => row.userId === USER_B && row.planId === PLAN_B)).toBe(true);
  });

  it("saves neither message when the helper's answer fails or is empty", async () => {
    mocks.aiStream.mockResolvedValue({ text: Promise.reject(new Error("provider refused")) });
    const failed = await call(chatPost, { planId: PLAN_B, content: "What should I do next?" }).response;
    expect(failed.status).toBe(502);
    expect(((await failed.json()) as { error: { code: string } }).error.code).toBe("ai_failed");
    expect(memoryRows("project_chat_messages")).toEqual([]);

    mocks.aiStream.mockResolvedValue({ text: Promise.resolve("   ") });
    const empty = await call(chatPost, { planId: PLAN_B, content: "Still there?" }).response;
    expect(empty.status).toBe(502);
    expect(memoryRows("project_chat_messages")).toEqual([]);
  });

  it("shows a friendly limit message when the helper cap is reached", async () => {
    mocks.aiStream.mockRejectedValue(new AiCapError(new Date("2026-05-05T00:00:00.000Z")));
    const response = await call(chatPost, { planId: PLAN_B, content: "Another question." }).response;
    expect(response.status).toBe(429);
    const body = (await response.json()) as { error: { message: string } };
    expect(body.error.message).toMatch(/project helper/i);
    expect(memoryRows("project_chat_messages")).toEqual([]);
  });

  it("accepts an Add more that stays inside the hours and budget, and refuses one that does not", async () => {
    mocks.aiObject.mockResolvedValue({
      weeks: [
        {
          week_number: 2,
          goal: "Finish the last piece.",
          tasks: [
            { title: "Set up the last piece", hours: 2, kind: "core" },
            { title: "Check the last result", hours: 2, kind: "core" },
            { title: "Run one extra trial", hours: 0.4, kind: "stretch" },
          ],
        },
      ],
    });
    const proposed = await call(replanPost, { planId: PLAN_B, offer: "add_more" }).response;
    expect(proposed.status).toBe(200);
    expect(mocks.aiObject).toHaveBeenCalledTimes(1);
    expect(mocks.aiObject.mock.calls[0]?.[0]).toMatchObject({ feature: "project_replan", userId: USER_B, scopeId: PLAN_B });
    const preview = (await proposed.json()) as { data: { proposal: { weeks: unknown[] } } };
    const accepted = await call(acceptPost, { planId: PLAN_B, ...preview.data.proposal }).response;
    expect(accepted.status).toBe(200);
    expect(mocks.aiObject).toHaveBeenCalledTimes(1);
    const stored = memoryRows("action_tasks").filter((row) => row.planId === PLAN_B);
    expect(stored.find((row) => row.id === "dddddddd-dddd-4ddd-8ddd-dddddddddd21")).toMatchObject({
      title: "Set up the work",
      status: "done",
    });
    expect(stored.some((row) => row.kind === "stretch" && row.title === "Run one extra trial")).toBe(true);
    expect(memoryRows("action_plans").find((row) => row.id === PLAN_B)?.adjustmentCount).toBe(1);

    resetMemory();
    seedPlans();
    mocks.aiObject.mockClear();
    const refused = await call(acceptPost, {
      planId: PLAN_B,
      hoursPerWeek: 4,
      totalWeeks: 2,
      budgetUsd: 25,
      weeks: [
        {
          week_number: 2,
          goal: "Too much work.",
          tasks: [
            { title: "Too much", hours: 3, kind: "core" },
            { title: "Still too much", hours: 3, kind: "core" },
          ],
        },
      ],
    }).response;
    expect(refused.status).toBe(400);
    expect(mocks.aiObject).not.toHaveBeenCalled();
    expect(memoryRows("action_plans").find((row) => row.id === PLAN_B)?.adjustmentCount).toBe(0);
    expect(memoryRows("action_tasks").some((row) => row.title === "Too much")).toBe(false);
  });

  const fittingAccept = {
    planId: PLAN_B,
    hoursPerWeek: 4,
    totalWeeks: 2,
    budgetUsd: 25,
    weeks: [
      {
        week_number: 2,
        goal: "Finish the last piece.",
        tasks: [
          { title: "Set up the last piece", hours: 2, kind: "core" as const },
          { title: "Check the last result", hours: 2, kind: "core" as const },
          { title: "Run one extra trial", hours: 0.4, kind: "stretch" as const },
        ],
      },
    ],
  };

  function daysAgo(days: number): string {
    return new Date(Date.now() - days * 24 * 60 * 60 * 1000).toISOString();
  }

  async function setPlan(patch: { model?: string | null; adjustmentCount?: number }) {
    await db.update(actionPlans).set(patch).where(eq(actionPlans.id, PLAN_B));
  }

  async function seedReplanUsage() {
    for (let index = 0; index < 3; index += 1) {
      await db.insert(aiUsage).values({
        id: `cccccccc-cccc-4ccc-8ccc-ccccccccccc${index}`,
        userId: USER_B,
        feature: "project_replan",
        scopeId: PLAN_B,
        model: "test",
        tokensIn: 1,
        tokensOut: 1,
        createdAt: new Date(),
      });
    }
  }

  it("accepts the third change in seven days and stores three timestamps", async () => {
    const earlier = [daysAgo(2), daysAgo(1)];
    await setPlan({ model: JSON.stringify(earlier), adjustmentCount: 2 });
    await seedReplanUsage();
    const response = await call(acceptPost, fittingAccept).response;
    expect(response.status).toBe(200);
    const body = (await response.json()) as { data: { capReached: boolean } };
    expect(body.data.capReached).toBe(true);
    expect(mocks.aiObject).not.toHaveBeenCalled();
    const plan = memoryRows("action_plans").find((row) => row.id === PLAN_B);
    expect(plan?.adjustmentCount).toBe(3);
    const saved = JSON.parse(String(plan?.model)) as string[];
    expect(saved.slice(0, 2)).toEqual(earlier);
    expect(saved).toHaveLength(3);
    expect(Number.isNaN(Date.parse(saved[2] ?? ""))).toBe(false);
    expect(plan?.styleProfile).toMatchObject({ version: 1 });
    expect(memoryRows("action_tasks").find((row) => row.id === "dddddddd-dddd-4ddd-8ddd-dddddddddd21")).toMatchObject({
      title: "Set up the work",
      status: "done",
    });
  });

  it("refuses a fourth accept and does not change tasks or adjustment_count", async () => {
    const earlier = [daysAgo(3), daysAgo(2), daysAgo(1)];
    await setPlan({ model: JSON.stringify(earlier), adjustmentCount: 3 });
    const beforeTasks = memoryRows("action_tasks");
    const response = await call(acceptPost, fittingAccept).response;
    expect(response.status).toBe(429);
    const body = (await response.json()) as { error: { message: string } };
    expect(body.error.message).toBe(REPLAN_CAP_MESSAGE);
    const plan = memoryRows("action_plans").find((row) => row.id === PLAN_B);
    expect(plan?.adjustmentCount).toBe(3);
    expect(plan?.model).toBe(JSON.stringify(earlier));
    expect(memoryRows("action_tasks")).toEqual(beforeTasks);
    expect(mocks.aiObject).not.toHaveBeenCalled();
  });

  it("does not count project_replan usage rows when no accepts are stored", async () => {
    await seedReplanUsage();
    const response = await call(acceptPost, fittingAccept).response;
    expect(response.status).toBe(200);
    expect(mocks.aiObject).not.toHaveBeenCalled();
    const plan = memoryRows("action_plans").find((row) => row.id === PLAN_B);
    expect(plan?.adjustmentCount).toBe(1);
    expect(JSON.parse(String(plan?.model))).toHaveLength(1);
  });

  it("leaves a non-log model value in place and still counts adjustment tasks", async () => {
    await setPlan({ model: "synthetic-model", adjustmentCount: 1 });
    const allowed = await call(acceptPost, fittingAccept).response;
    expect(allowed.status).toBe(200);
    expect(memoryRows("action_plans").find((row) => row.id === PLAN_B)?.model).toBe("synthetic-model");

    resetMemory();
    seedPlans();
    await setPlan({ model: "synthetic-model", adjustmentCount: 4 });
    const base = Date.now();
    for (let index = 0; index < 3; index += 1) {
      seedMemory("action_tasks", [
        {
          id: `eeeeeeee-eeee-4eee-8eee-eeeeeeeeeee${index}`,
          planId: PLAN_B,
          userId: USER_B,
          title: `Adjusted ${index}`,
          status: "todo",
          sortOrder: 20 + index,
          origin: "ai",
          originKey: `replan-seed-${index}`,
          explanation: "Finish the last piece.",
          weekNumber: 2,
          estHours: "0.1",
          kind: "stretch",
          addedInAdjustment: true,
          createdAt: new Date(base - index * 60_000),
          updatedAt: new Date(base - index * 60_000),
        },
      ]);
    }
    const beforeTasks = memoryRows("action_tasks");
    const refused = await call(acceptPost, fittingAccept).response;
    expect(refused.status).toBe(429);
    const plan = memoryRows("action_plans").find((row) => row.id === PLAN_B);
    expect(plan?.model).toBe("synthetic-model");
    expect(plan?.adjustmentCount).toBe(4);
    expect(memoryRows("action_tasks")).toEqual(beforeTasks);
  });
});

describe("action page with a missing 0016 column", () => {
  beforeEach(() => {
    resetMemory();
    mocks.user = { id: USER_B, year: 2, onboardedAt: new Date("2026-01-01T00:00:00.000Z") };
  });

  it("does not throw when hours_per_week is missing and still renders ActionDashboard", async () => {
    const missing = Object.assign(new Error('column "hours_per_week" of relation "action_plans" does not exist'), {
      code: "42703",
    });
    vi.spyOn(db, "select").mockImplementation(() => {
      throw missing;
    });
    try {
      const { default: ActionPage } = await import("@/app/(app)/action/page");
      const page = await ActionPage({ searchParams: Promise.resolve({}) });
      expect(hasComponent(page, "ActionDashboard")).toBe(true);
    } finally {
      vi.mocked(db.select).mockRestore();
    }
  });
});
