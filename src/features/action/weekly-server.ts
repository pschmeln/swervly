/**
 * Weekly plan, check-ins, the project helper, and schedule changes.
 * The user id comes from the session. A plan id in the body must be that student's active plan.
 */
import { and, eq } from "drizzle-orm";
import { skillRecord } from "@/features/action/setup";
import { db } from "@/db";
import {
  actionPlans,
  actionTasks,
  projectChatMessages,
  projectCheckins,
  studentSkills,
  type ActionPlan,
  type ActionTask,
} from "@/db/schema";
import {
  ADJUSTMENTS_PER_WEEK,
  completedThrough,
  currentWeekNumber,
  decideOffers,
  dueCheckinWeek,
  openWeekNumbers,
  parseHours,
  type PaceTask,
  type WeekSignal,
} from "@/features/action/adjust";
import { isMissingActionRelation, isMissingOptionalActionTable } from "@/features/action/db-errors";
import { TIMEFRAME_MESSAGE } from "@/features/action/generate";
import { buildChatSystem } from "@/features/action/prompts/chat";
import { planRewrite } from "@/features/action/replan";
import { mergeRemaining, weeksFromTasks, type MergeLimits, type MergeTask } from "@/features/action/replan-merge";
import { getActivePlan } from "@/features/action/server";
import { isMissingSetupColumn } from "@/features/action/setup-server";
import type { StyleProfile } from "@/features/action/style";
import type { AcceptReplanInput, ChatInput, CheckinInput, ReplanInput } from "@/features/action/weekly-schemas";
import {
  CHAT_CAP_MESSAGE,
  REPLAN_CAP_MESSAGE,
  type Difficulty,
  type Offer,
  type ReplanPreview,
  type ScheduleChange,
  type WeeklyPlanView,
} from "@/features/action/weekly-types";
import { ApiError } from "@/lib/api";
import { aiStream } from "@/lib/ai/client";
import { AiCapError, AiFailedError } from "@/lib/ai/errors";
import { BUDGET_USD } from "@/features/action/setup-rules";
import { isUndefinedTable } from "@/lib/db-errors";
import { errorChain } from "@/lib/failure-chain";
import { wrapAsData } from "@/lib/ai/prompt";

const WEEK_MS = 7 * 24 * 60 * 60 * 1000;

function isUndefinedColumn(error: unknown): boolean {
  return errorChain(error).some((part) => {
    if (typeof part === "object" && part !== null && (part as { code?: unknown }).code === "42703") return true;
    return part instanceof Error && /\b42703\b/.test(part.message);
  });
}

/** Missing 0016 columns and tables stay quiet on the page. Older columns still throw from account export. */
function isQuietWeeklyError(error: unknown): boolean {
  if (error instanceof ApiError && error.code === "action_unavailable") return true;
  return (
    isUndefinedColumn(error) ||
    isMissingSetupColumn(error) ||
    isMissingActionRelation(error) ||
    isUndefinedTable(error) ||
    isMissingOptionalActionTable(error)
  );
}

function failUnavailable(error: unknown): never {
  if (isQuietWeeklyError(error)) {
    throw new ApiError(503, "action_unavailable", "My plan setup is not available on this database yet.");
  }
  throw error;
}

function taskStatus(value: string): "todo" | "doing" | "done" {
  if (value === "done" || value === "doing") return value;
  return "todo";
}

function taskKind(value: string): "core" | "stretch" {
  return value === "stretch" ? "stretch" : "core";
}

function mergeTasks(tasks: readonly ActionTask[]): MergeTask[] {
  return tasks.flatMap((task) => {
    if (task.weekNumber == null) return [];
    return [
      {
        id: task.id,
        title: task.title,
        status: taskStatus(task.status),
        weekNumber: task.weekNumber,
        hours: parseHours(task.estHours),
        kind: taskKind(task.kind),
        sortOrder: task.sortOrder,
        goal: task.explanation.trim() || "This week.",
      },
    ];
  });
}

function paceOf(tasks: readonly MergeTask[]): PaceTask[] {
  return tasks.map((task) => ({ weekNumber: task.weekNumber, status: task.status }));
}

function readText(value: unknown, fallback: string): string {
  return typeof value === "string" && value.trim() ? value.trim() : fallback;
}

function readMaterials(value: unknown): { item: string; cost: number }[] {
  if (!Array.isArray(value)) return [];
  const materials: { item: string; cost: number }[] = [];
  for (const item of value) {
    if (!item || typeof item !== "object") continue;
    const record = item as { item?: unknown; cost?: unknown };
    const cost = typeof record.cost === "number" ? record.cost : typeof record.cost === "string" ? Number(record.cost) : Number.NaN;
    if (typeof record.item !== "string" || !record.item.trim() || !Number.isFinite(cost)) continue;
    materials.push({ item: record.item.trim(), cost });
  }
  return materials;
}

function readProfile(value: unknown): StyleProfile | null {
  if (!value || typeof value !== "object") return null;
  const record = value as Partial<StyleProfile>;
  if (record.version !== 1 || !record.settings) return null;
  const { spec, plan, share, framing, pacing } = record.settings;
  if (![spec, plan, share, framing, pacing].every((item) => typeof item === "string")) return null;
  return record as StyleProfile;
}

function readSkillIds(value: unknown): string[] {
  if (!Array.isArray(value)) return [];
  return value.filter((item): item is string => typeof item === "string" && item.length > 0);
}

function limitsOf(plan: ActionPlan): { hoursPerWeek: number; totalWeeks: number; budgetUsd: number } | null {
  const hoursPerWeek = plan.hoursPerWeek;
  const totalWeeks = plan.totalWeeks;
  const budgetUsd = plan.budgetUsd;
  if (hoursPerWeek == null || totalWeeks == null || budgetUsd == null) return null;
  if (hoursPerWeek < 1 || hoursPerWeek > 20 || totalWeeks < 2 || totalWeeks > 16 || budgetUsd < BUDGET_USD.min || budgetUsd > BUDGET_USD.max) return null;
  return { hoursPerWeek, totalWeeks, budgetUsd };
}

function limitsFor(plan: ActionPlan): MergeLimits | null {
  const limits = limitsOf(plan);
  if (!limits) return null;
  const targetSkillIds = readSkillIds(plan.targetSkillIds);
  if (targetSkillIds.length < 1) return null;
  return {
    ...limits,
    materials: readMaterials(plan.materials),
    targetSkillIds,
    title: readText(plan.goalTitle, "Project"),
    summary: readText(plan.summary, "Project"),
    why: readText(plan.why, "Project"),
    deliverable: readText(plan.deliverable, "Project"),
    safetyNote: readText(plan.safetyNote, ""),
  };
}

type SavedCheckin = { weekNumber: number; difficulty: Difficulty; hoursSpent: number | null };

function isDifficulty(value: unknown): value is Difficulty {
  return value === "too_easy" || value === "about_right" || value === "too_hard";
}

async function readCheckins(userId: string, planId: string): Promise<SavedCheckin[]> {
  try {
    const rows = await db
      .select({
        weekNumber: projectCheckins.weekNumber,
        difficulty: projectCheckins.difficulty,
        hoursSpent: projectCheckins.hoursSpent,
      })
      .from(projectCheckins)
      .where(and(eq(projectCheckins.userId, userId), eq(projectCheckins.planId, planId)));
    return rows.flatMap((row) => {
      if (!isDifficulty(row.difficulty)) return [];
      return [{ weekNumber: row.weekNumber, difficulty: row.difficulty, hoursSpent: row.hoursSpent == null ? null : parseHours(row.hoursSpent) }];
    });
  } catch (error) {
    if (isMissingOptionalActionTable(error) || isUndefinedTable(error) || isUndefinedColumn(error)) return [];
    throw error;
  }
}

async function readMessages(userId: string, planId: string): Promise<WeeklyPlanView["messages"]> {
  try {
    const rows = await db
      .select({
        id: projectChatMessages.id,
        role: projectChatMessages.role,
        content: projectChatMessages.content,
        createdAt: projectChatMessages.createdAt,
      })
      .from(projectChatMessages)
      .where(and(eq(projectChatMessages.userId, userId), eq(projectChatMessages.planId, planId)));
    return rows
      .filter((row) => row.role === "user" || row.role === "assistant")
      .sort((left, right) => left.createdAt.getTime() - right.createdAt.getTime())
      .slice(-40)
      .map((row) => ({ id: row.id, role: row.role as "user" | "assistant", content: row.content }));
  } catch (error) {
    if (isMissingOptionalActionTable(error) || isUndefinedTable(error) || isUndefinedColumn(error)) return [];
    throw error;
  }
}

function inRollingWeek(time: number, now: Date): boolean {
  return time >= now.getTime() - WEEK_MS && time <= now.getTime();
}

function instant(value: unknown): number | null {
  if (value instanceof Date) {
    const time = value.getTime();
    return Number.isNaN(time) ? null : time;
  }
  if (typeof value === "string" && value.trim()) {
    const time = Date.parse(value);
    return Number.isNaN(time) ? null : time;
  }
  return null;
}

/**
 * Accept times live in action_plans.model, which nothing else writes.
 * null means the column is empty. A JSON array of strings is the log.
 * Any other value is left untouched, so this returns null.
 */
function parseAcceptTimes(value: unknown): string[] | null {
  if (value == null) return [];
  let parsed: unknown = value;
  if (typeof value === "string") {
    try {
      parsed = JSON.parse(value);
    } catch {
      return null;
    }
  }
  if (!Array.isArray(parsed) || parsed.some((item) => typeof item !== "string")) return null;
  return parsed;
}

function countAcceptTimes(times: readonly string[], now: Date): number {
  let count = 0;
  for (const stamp of times) {
    const time = instant(stamp);
    if (time != null && inRollingWeek(time, now)) count += 1;
  }
  return count;
}

/** One accept can insert several tasks. Those share a created_at, so they count once. */
async function adjustmentBatches(userId: string, now: Date): Promise<number> {
  const rows = await db
    .select({ createdAt: actionTasks.createdAt })
    .from(actionTasks)
    .where(and(eq(actionTasks.userId, userId), eq(actionTasks.addedInAdjustment, true)));
  const seen = new Set<number>();
  for (const row of rows) {
    const time = instant(row.createdAt);
    if (time != null && inRollingWeek(time, now)) seen.add(time);
  }
  return seen.size;
}

/**
 * Accepted schedule changes in the rolling 7 days.
 * project_replan usage rows are the model-call cap inside aiObject, not this cap.
 * A proposal that is not accepted does not count.
 */
async function acceptedThisWeek(userId: string, plan: ActionPlan, now: Date): Promise<{ count: number; times: string[] | null }> {
  const times = parseAcceptTimes(plan.model);
  const fromTasks = await adjustmentBatches(userId, now);
  const fromLog = times == null ? 0 : countAcceptTimes(times, now);
  return { count: Math.max(fromLog, fromTasks), times };
}

function signalFrom(checkins: readonly SavedCheckin[], tasks: readonly MergeTask[]): WeekSignal | null {
  const latest = [...checkins].sort((left, right) => right.weekNumber - left.weekNumber)[0];
  if (!latest) return null;
  const rows = tasks.filter((task) => task.weekNumber === latest.weekNumber);
  return {
    difficulty: latest.difficulty,
    hoursSpent: latest.hoursSpent,
    plannedHours: rows.reduce((sum, task) => sum + task.hours, 0),
    allTasksDone: rows.length > 0 && rows.every((task) => task.status === "done"),
  };
}

function viewFor(
  plan: ActionPlan,
  tasks: readonly MergeTask[],
  limits: MergeLimits,
  checkins: readonly SavedCheckin[],
  messages: WeeklyPlanView["messages"],
  adjustments: number,
  now: Date,
): WeeklyPlanView {
  const pace = paceOf(tasks);
  const currentWeek = currentWeekNumber(plan.startedAt, limits.totalWeeks, now);
  const checkedInWeeks = checkins.map((checkin) => checkin.weekNumber);
  return {
    planId: plan.id,
    title: limits.title,
    safetyNote: limits.safetyNote || null,
    currentWeek,
    hoursPerWeek: limits.hoursPerWeek,
    totalWeeks: limits.totalWeeks,
    budgetUsd: limits.budgetUsd,
    weeks: weeksFromTasks(tasks, limits.totalWeeks),
    dueCheckin: dueCheckinWeek(pace, checkedInWeeks, currentWeek),
    offers: decideOffers({
      tasks: pace,
      currentWeek,
      totalWeeks: limits.totalWeeks,
      signal: signalFrom(checkins, tasks),
      adjustmentsThisWeek: adjustments,
    }),
    checkedInWeeks,
    messages,
    capReached: adjustments >= ADJUSTMENTS_PER_WEEK,
  };
}

async function readBundle(userId: string): Promise<{ plan: ActionPlan; tasks: ActionTask[] } | null> {
  const bundle = await getActivePlan(userId);
  if (!bundle || bundle.plan.kind !== "skill_project") return null;
  return bundle;
}

async function requireBundle(userId: string, planId: string): Promise<{ plan: ActionPlan; tasks: MergeTask[]; limits: MergeLimits }> {
  try {
    const bundle = await readBundle(userId);
    const limits = bundle ? limitsFor(bundle.plan) : null;
    if (!bundle || bundle.plan.id !== planId || !limits) {
      throw new ApiError(404, "not_found", "Plan not found.");
    }
    return { plan: bundle.plan, tasks: mergeTasks(bundle.tasks), limits };
  } catch (error) {
    if (error instanceof ApiError) throw error;
    failUnavailable(error);
  }
}

/** The signed-in student's active skill project, or null when the weekly view cannot be loaded. */
export async function loadWeeklyPlan(userId: string, now = new Date()): Promise<WeeklyPlanView | null> {
  if (!userId) return null;
  try {
    const bundle = await readBundle(userId);
    if (!bundle) return null;
    const limits = limitsFor(bundle.plan);
    const tasks = mergeTasks(bundle.tasks);
    if (!limits || tasks.length === 0) return null;
    const [checkins, messages, accepted] = await Promise.all([
      readCheckins(userId, bundle.plan.id),
      readMessages(userId, bundle.plan.id),
      acceptedThisWeek(userId, bundle.plan, now),
    ]);
    return viewFor(bundle.plan, tasks, limits, checkins, messages, accepted.count, now);
  } catch (error) {
    if (isQuietWeeklyError(error)) return null;
    throw error;
  }
}

export async function saveCheckin(userId: string, input: CheckinInput, now = new Date()): Promise<WeeklyPlanView> {
  const { plan, tasks, limits } = await requireBundle(userId, input.planId);
  const currentWeek = currentWeekNumber(plan.startedAt, limits.totalWeeks, now);
  const existing = await readCheckins(userId, plan.id);
  if (existing.some((checkin) => checkin.weekNumber === input.weekNumber)) {
    throw new ApiError(409, "checkin_exists", "You already checked in for this week.");
  }
  const due = dueCheckinWeek(paceOf(tasks), existing.map((checkin) => checkin.weekNumber), currentWeek);
  if (due !== input.weekNumber) {
    throw new ApiError(400, "checkin_not_due", "That week does not need a check-in yet.");
  }
  const note = input.note?.trim() ? input.note.trim() : null;
  try {
    await db.insert(projectCheckins).values({
      id: crypto.randomUUID(),
      planId: plan.id,
      userId,
      weekNumber: input.weekNumber,
      difficulty: input.difficulty,
      hoursSpent: input.hoursSpent.toFixed(1),
      note,
      createdAt: now,
    });
  } catch (error) {
    failUnavailable(error);
  }
  const checkins = await readCheckins(userId, plan.id);
  const [messages, accepted] = await Promise.all([readMessages(userId, plan.id), acceptedThisWeek(userId, plan, now)]);
  return viewFor(plan, tasks, limits, checkins, messages, accepted.count, now);
}

function chatContext(plan: ActionPlan, tasks: readonly MergeTask[], limits: MergeLimits, now: Date) {
  const currentWeek = currentWeekNumber(plan.startedAt, limits.totalWeeks, now);
  return {
    title: limits.title,
    summary: limits.summary,
    why: limits.why,
    deliverable: limits.deliverable,
    safetyNote: limits.safetyNote || null,
    currentWeek,
    totalWeeks: limits.totalWeeks,
    hoursPerWeek: limits.hoursPerWeek,
    profile: readProfile(plan.styleProfile),
    ratings: [] as { name: string; rating: number }[],
    tasks: tasks.map((task) => ({ weekNumber: task.weekNumber, title: task.title, done: task.status === "done" })),
  };
}

async function readRatings(userId: string): Promise<{ name: string; rating: number }[]> {
  try {
    const rows = await db
      .select({ skillId: studentSkills.skillId, rating: studentSkills.rating })
      .from(studentSkills)
      .where(eq(studentSkills.userId, userId));
    return rows.flatMap((row) => {
      if (row.rating < 1 || row.rating > 5) return [];
      return [{ name: skillRecord(row.skillId)?.name ?? row.skillId, rating: row.rating }];
    });
  } catch (error) {
    if (isMissingOptionalActionTable(error) || isUndefinedTable(error) || isUndefinedColumn(error)) return [];
    throw error;
  }
}

export async function streamProjectChat(userId: string, input: ChatInput, abortSignal: AbortSignal, now = new Date()): Promise<Response> {
  const { plan, tasks, limits } = await requireBundle(userId, input.planId);
  const saved = await readMessages(userId, plan.id);
  const context = chatContext(plan, tasks, limits, now);
  context.ratings = await readRatings(userId);
  const messages = [
    ...saved.map((message) => ({
      role: message.role,
      content: message.role === "user" ? wrapAsData("student", message.content) : message.content,
    })),
    { role: "user" as const, content: wrapAsData("student", input.content) },
  ];
  let result: Awaited<ReturnType<typeof aiStream>>;
  try {
    result = await aiStream({
      feature: "project_chat",
      userId,
      scopeId: plan.id,
      system: buildChatSystem(context),
      messages,
      abortSignal,
    });
  } catch (error) {
    if (error instanceof AiCapError) throw new ApiError(429, "ai_cap_reached", CHAT_CAP_MESSAGE);
    throw error;
  }
  // Wait for the whole answer before saving anything: a failed or empty reply saves neither message,
  // so the student's question never sits in the history without an answer.
  let text: string;
  try {
    text = (await result.text).trim().slice(0, 8000);
  } catch (error) {
    if (error instanceof ApiError) throw error;
    throw new AiFailedError();
  }
  if (!text) throw new AiFailedError();
  const createdAt = now;
  try {
    await db.batch([
      db.insert(projectChatMessages).values({
        id: crypto.randomUUID(),
        planId: plan.id,
        userId,
        role: "user",
        content: input.content,
        createdAt,
      }),
      db.insert(projectChatMessages).values({
        id: crypto.randomUUID(),
        planId: plan.id,
        userId,
        role: "assistant",
        content: text,
        createdAt: new Date(createdAt.getTime() + 1),
      }),
    ]);
  } catch (error) {
    failUnavailable(error);
  }
  return new Response(text, { headers: { "content-type": "text/plain; charset=utf-8" } });
}

function doneHoursExceed(tasks: readonly MergeTask[], hoursPerWeek: number): boolean {
  const maxTenths = hoursPerWeek * 11;
  const byWeek = new Map<number, number>();
  for (const task of tasks) {
    if (task.status !== "done") continue;
    byWeek.set(task.weekNumber, (byWeek.get(task.weekNumber) ?? 0) + Math.round(task.hours * 10));
  }
  for (const tenths of byWeek.values()) {
    if (tenths > maxTenths) return true;
  }
  return false;
}

function changeLimits(
  offer: ScheduleChange,
  limits: MergeLimits,
  tasks: readonly MergeTask[],
  requested: { hoursPerWeek?: number; totalWeeks?: number; budgetUsd?: number },
): MergeLimits {
  if (offer === "timeframe") {
    const hoursPerWeek = requested.hoursPerWeek;
    const totalWeeks = requested.totalWeeks;
    const budgetUsd = requested.budgetUsd;
    if (hoursPerWeek == null || totalWeeks == null || budgetUsd == null) {
      throw new ApiError(400, "invalid_body", "Enter hours, weeks, and a budget.");
    }
    const lastDone = tasks.reduce((max, task) => (task.status === "done" ? Math.max(max, task.weekNumber) : max), 0);
    if (totalWeeks < lastDone) {
      throw new ApiError(400, "finished_week", "Finished weeks stay. Pick at least that many weeks.");
    }
    if (doneHoursExceed(tasks, hoursPerWeek)) {
      throw new ApiError(400, "hours_too_low", "Finished work is already over that weekly limit. Pick more hours.");
    }
    const cost = limits.materials.reduce((sum, item) => sum + item.cost, 0);
    if (cost > budgetUsd) {
      throw new ApiError(400, "budget_too_low", "Materials already cost more than that budget.");
    }
    return { ...limits, hoursPerWeek, totalWeeks, budgetUsd };
  }
  if (offer === "finish_early") {
    const doneWeeks = completedThrough(paceOf(tasks), limits.totalWeeks);
    const totalWeeks = Math.max(2, doneWeeks);
    if (totalWeeks >= limits.totalWeeks) {
      throw new ApiError(400, "offer_unavailable", "The plan is already as short as the finished weeks allow.");
    }
    return { ...limits, totalWeeks };
  }
  return limits;
}

async function assertOffer(userId: string, offer: ScheduleChange, tasks: readonly MergeTask[], plan: ActionPlan, limits: MergeLimits, now: Date) {
  const accepted = await acceptedThisWeek(userId, plan, now);
  if (accepted.count >= ADJUSTMENTS_PER_WEEK) {
    throw new ApiError(429, "ai_cap_reached", REPLAN_CAP_MESSAGE);
  }
  if (offer === "timeframe") return;
  const offers = decideOffers({
    tasks: paceOf(tasks),
    currentWeek: currentWeekNumber(plan.startedAt, limits.totalWeeks, now),
    totalWeeks: limits.totalWeeks,
    signal: signalFrom(await readCheckins(userId, plan.id), tasks),
    adjustmentsThisWeek: accepted.count,
  });
  if (!offers.includes(offer as Offer)) {
    throw new ApiError(400, "offer_unavailable", "That change is not available right now.");
  }
}

async function rewriteWeeks(
  userId: string,
  plan: ActionPlan,
  tasks: readonly MergeTask[],
  next: MergeLimits,
  offer: ScheduleChange,
) {
  return planRewrite(
    {
      userId,
      planId: plan.id,
      offer,
      hoursPerWeek: next.hoursPerWeek,
      totalWeeks: next.totalWeeks,
      budgetUsd: next.budgetUsd,
      profile: readProfile(plan.styleProfile),
      targetSkillIds: next.targetSkillIds,
      openWeeks: promptWeeks(tasks, next.totalWeeks),
    },
    (weeks) => {
      const merged = mergeRemaining(tasks, weeks, next);
      return merged.ok ? [] : merged.errors;
    },
  );
}

function promptWeeks(tasks: readonly MergeTask[], totalWeeks: number) {
  return openWeekNumbers(paceOf(tasks), totalWeeks).map((weekNumber) => {
    const rows = tasks.filter((task) => task.weekNumber === weekNumber);
    const locked = rows.filter((task) => task.status === "done");
    return {
      weekNumber,
      lockedHours: locked.reduce((sum, task) => sum + task.hours, 0),
      lockedCount: locked.length,
      tasks: rows.map((task) => ({ title: task.title, hours: task.hours, done: task.status === "done" })),
    };
  });
}

export async function proposeChange(userId: string, input: ReplanInput, now = new Date()): Promise<ReplanPreview> {
  const { plan, tasks, limits } = await requireBundle(userId, input.planId);
  await assertOffer(userId, input.offer, tasks, plan, limits, now);
  const next = changeLimits(input.offer, limits, tasks, input);
  const open = openWeekNumbers(paceOf(tasks), next.totalWeeks);
  const proposalWeeks = open.length === 0 ? [] : await rewriteWeeks(userId, plan, tasks, next, input.offer);
  const merged = mergeRemaining(tasks, proposalWeeks, next);
  if (!merged.ok) throw new ApiError(422, "project_unfit", TIMEFRAME_MESSAGE);
  return {
    before: weeksFromTasks(tasks, limits.totalWeeks),
    after: merged.weeks,
    proposal: {
      hoursPerWeek: next.hoursPerWeek,
      totalWeeks: next.totalWeeks,
      budgetUsd: next.budgetUsd,
      weeks: proposalWeeks,
    },
  };
}

export async function acceptChange(userId: string, input: AcceptReplanInput, now = new Date()): Promise<WeeklyPlanView> {
  const { plan, tasks, limits } = await requireBundle(userId, input.planId);
  const accepted = await acceptedThisWeek(userId, plan, now);
  if (accepted.count >= ADJUSTMENTS_PER_WEEK) {
    throw new ApiError(429, "ai_cap_reached", REPLAN_CAP_MESSAGE);
  }
  const next: MergeLimits = {
    ...limits,
    hoursPerWeek: input.hoursPerWeek,
    totalWeeks: input.totalWeeks,
    budgetUsd: input.budgetUsd,
  };
  if (doneHoursExceed(tasks, next.hoursPerWeek)) {
    throw new ApiError(400, "hours_too_low", "Finished work is already over that weekly limit. Pick more hours.");
  }
  const merged = mergeRemaining(tasks, input.weeks, next);
  if (!merged.ok) throw new ApiError(400, "project_rejected", "That change doesn't fit this timeframe or budget.");
  const kept = new Set(merged.tasks.flatMap((task) => (task.kept && task.id ? [task.id] : [])));
  for (const task of tasks) {
    if (task.status === "done" && !kept.has(task.id)) {
      throw new ApiError(400, "finished_task_changed", "Finished tasks cannot change.");
    }
  }
  const dropped = tasks.filter((task) => !kept.has(task.id)).map((task) => task.id);
  const created = merged.tasks.filter((task) => !task.kept);
  const rows = created.map((task, index) => ({
    id: crypto.randomUUID(),
    planId: plan.id,
    userId,
    title: task.title,
    description: null,
    phase: "practice" as const,
    status: "todo" as const,
    sortOrder: task.weekNumber * 10 + index,
    origin: "ai" as const,
    originKey: `replan-${crypto.randomUUID()}`,
    explanation: task.goal,
    dueOn: null,
    completedAt: null,
    createdAt: now,
    updatedAt: now,
    weekNumber: task.weekNumber,
    estHours: task.hours.toFixed(1),
    kind: task.kind,
    addedInAdjustment: true,
  }));
  const deletes = dropped.map((id) =>
    db.delete(actionTasks).where(and(eq(actionTasks.userId, userId), eq(actionTasks.id, id))),
  );
  const inserts = rows.map((row) => db.insert(actionTasks).values(row));
  const acceptLog = accepted.times == null ? null : JSON.stringify([...accepted.times, now.toISOString()]);
  const update = db
    .update(actionPlans)
    .set({
      hoursPerWeek: next.hoursPerWeek,
      totalWeeks: next.totalWeeks,
      budgetUsd: next.budgetUsd,
      weeklyHours: next.hoursPerWeek,
      horizonWeeks: next.totalWeeks,
      adjustmentCount: plan.adjustmentCount + 1,
      updatedAt: now,
      ...(acceptLog == null ? {} : { model: acceptLog }),
    })
    .where(and(eq(actionPlans.userId, userId), eq(actionPlans.id, plan.id), eq(actionPlans.status, "active")));
  try {
    await db.batch([...deletes, ...inserts, update] as never);
  } catch (error) {
    failUnavailable(error);
  }
  const refreshed = await requireBundle(userId, plan.id);
  const [checkins, messages, saved] = await Promise.all([
    readCheckins(userId, plan.id),
    readMessages(userId, plan.id),
    acceptedThisWeek(userId, refreshed.plan, now),
  ]);
  return viewFor(refreshed.plan, refreshed.tasks, refreshed.limits, checkins, messages, saved.count, now);
}
