/**
 * When to offer a schedule change (Z6, D12). Pure: no database and no model.
 *
 * Add more: the week felt too easy, or every task was done in under 70% of the planned hours,
 * or the student is at least one week ahead.
 * Lighten: the week felt too hard, or the hours spent are over 130% of the planned hours.
 * Catch up: past weeks still have at least as many open tasks as one of those weeks.
 * Ahead by a week: every task through the current week is done. Offer Add more or Finish early.
 * Offers stop after 3 accepted changes in a rolling 7 days.
 */
import type { Difficulty, Offer } from "@/features/action/weekly-types";

const WEEK_MS = 7 * 24 * 60 * 60 * 1000;

export const ADJUSTMENTS_PER_WEEK = 3;

export type PaceTask = {
  weekNumber: number;
  status: string;
};

export type WeekSignal = {
  difficulty: Difficulty | null;
  hoursSpent: number | null;
  plannedHours: number;
  allTasksDone: boolean;
};

export function parseHours(value: unknown): number {
  if (typeof value === "number" && Number.isFinite(value)) return value;
  if (typeof value === "string" && value.trim()) {
    const parsed = Number(value);
    if (Number.isFinite(parsed)) return parsed;
  }
  return 0;
}

/** Calendar week of the project, from 1 through totalWeeks. A missing start stays on week 1. */
export function currentWeekNumber(startedAt: Date | null, totalWeeks: number, now: Date): number {
  const span = Math.min(16, Math.max(1, Math.trunc(totalWeeks) || 1));
  if (!startedAt || Number.isNaN(startedAt.getTime())) return 1;
  const elapsed = now.getTime() - startedAt.getTime();
  if (elapsed < 0) return 1;
  return Math.min(span, Math.floor(elapsed / WEEK_MS) + 1);
}

/** Highest week N such that weeks 1..N each have tasks and every one of those tasks is done. */
export function completedThrough(tasks: readonly PaceTask[], totalWeeks: number): number {
  let done = 0;
  for (let week = 1; week <= totalWeeks; week += 1) {
    const rows = tasks.filter((task) => task.weekNumber === week);
    if (rows.length === 0 || rows.some((task) => task.status !== "done")) break;
    done = week;
  }
  return done;
}

/**
 * Behind by at least one week's worth of tasks: open tasks in weeks that have already ended
 * are at least as many as the tasks in one of those weeks.
 */
export function behindByAWeek(tasks: readonly PaceTask[], currentWeek: number): boolean {
  const past = tasks.filter((task) => task.weekNumber < currentWeek);
  if (past.length === 0) return false;
  const unfinished = past.filter((task) => task.status !== "done").length;
  const sizes = new Map<number, number>();
  for (const task of past) sizes.set(task.weekNumber, (sizes.get(task.weekNumber) ?? 0) + 1);
  const oneWeek = Math.max(...sizes.values());
  return oneWeek > 0 && unfinished >= oneWeek;
}

/** Ahead by at least one week: the current week is already fully done. */
export function aheadByAWeek(tasks: readonly PaceTask[], currentWeek: number, totalWeeks: number): boolean {
  return completedThrough(tasks, totalWeeks) >= currentWeek;
}

/** Weeks that are not fully finished. A week with no tasks yet is open. */
export function openWeekNumbers(tasks: readonly PaceTask[], totalWeeks: number): number[] {
  const weeks: number[] = [];
  for (let week = 1; week <= totalWeeks; week += 1) {
    const rows = tasks.filter((task) => task.weekNumber === week);
    const frozen = rows.length > 0 && rows.every((task) => task.status === "done");
    if (!frozen) weeks.push(week);
  }
  return weeks;
}

/**
 * The earliest week that still needs a check-in. A week is due when its tasks are all checked,
 * or when that week has already ended.
 */
export function dueCheckinWeek(
  tasks: readonly PaceTask[],
  checkedInWeeks: readonly number[],
  currentWeek: number,
): number | null {
  const asked = new Set(checkedInWeeks);
  const weeks = [...new Set(tasks.map((task) => task.weekNumber))].filter((week) => week >= 1).sort((a, b) => a - b);
  for (const week of weeks) {
    if (asked.has(week)) continue;
    const rows = tasks.filter((task) => task.weekNumber === week);
    const allDone = rows.length > 0 && rows.every((task) => task.status === "done");
    if (allDone || week < currentWeek) return week;
  }
  return null;
}

function underSeventy(spent: number, planned: number): boolean {
  if (!(planned > 0) || !Number.isFinite(spent)) return false;
  return spent * 10 < planned * 7;
}

function overOneThirty(spent: number, planned: number): boolean {
  if (!(planned > 0) || !Number.isFinite(spent)) return false;
  return spent * 10 > planned * 13;
}

export function decideOffers(input: {
  tasks: readonly PaceTask[];
  currentWeek: number;
  totalWeeks: number;
  signal: WeekSignal | null;
  adjustmentsThisWeek: number;
}): Offer[] {
  if (input.adjustmentsThisWeek >= ADJUSTMENTS_PER_WEEK) return [];
  const offers: Offer[] = [];
  const signal = input.signal;
  const easy =
    signal?.difficulty === "too_easy" ||
    (signal?.allTasksDone === true && signal.hoursSpent != null && underSeventy(signal.hoursSpent, signal.plannedHours));
  const hard =
    signal?.difficulty === "too_hard" ||
    (signal?.hoursSpent != null && overOneThirty(signal.hoursSpent, signal.plannedHours));
  const doneWeeks = completedThrough(input.tasks, input.totalWeeks);
  const ahead = doneWeeks >= input.currentWeek;
  if (easy || ahead) offers.push("add_more");
  if (hard) offers.push("lighten");
  if (behindByAWeek(input.tasks, input.currentWeek)) offers.push("catch_up");
  // Finish early keeps at least 2 weeks, so it is offered only when that is shorter than the plan.
  if (ahead && Math.max(2, doneWeeks) < input.totalWeeks) offers.push("finish_early");
  return offers;
}

export type HomePlanFields = {
  goalTitle: string;
  startedAt: Date | null;
  totalWeeks: number | null;
};

export type HomeTaskFields = {
  title: string;
  status: string;
  weekNumber: number | null;
  sortOrder: number;
};

/**
 * Home's next task. Weekly plans use the next unchecked task of the current week.
 * A plan with no week numbers keeps the first unchecked task.
 */
export function homePlanSummary(
  plan: HomePlanFields,
  tasks: readonly HomeTaskFields[],
  now: Date,
): { goalTitle: string; nextTask: string | null; nextTasks: string[] } {
  const ordered = [...tasks].sort((left, right) => left.sortOrder - right.sortOrder || left.title.localeCompare(right.title));
  const weeked = ordered.filter((task): task is HomeTaskFields & { weekNumber: number } => task.weekNumber != null);
  if (weeked.length === 0) {
    const open = ordered.filter((task) => task.status !== "done").map((task) => task.title);
    return { goalTitle: plan.goalTitle, nextTask: open[0] ?? null, nextTasks: open.slice(0, 3) };
  }
  const span = plan.totalWeeks ?? Math.max(...weeked.map((task) => task.weekNumber));
  const current = currentWeekNumber(plan.startedAt, span, now);
  const next = weeked.find((task) => task.weekNumber === current && task.status !== "done");
  // Up to three open steps: this week's first, then the weeks after it.
  const upcoming = weeked
    .filter((task) => task.weekNumber >= current && task.status !== "done")
    .sort((left, right) => left.weekNumber - right.weekNumber || left.sortOrder - right.sortOrder)
    .slice(0, 3)
    .map((task) => task.title);
  return { goalTitle: plan.goalTitle, nextTask: next?.title ?? null, nextTasks: upcoming };
}
