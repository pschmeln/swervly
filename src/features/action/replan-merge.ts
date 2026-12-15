/**
 * Merge a schedule proposal onto the tasks that are already done.
 * Finished tasks stay. The same fit checks as project generation run on the result.
 */
import { checkProject, toTenths, type GeneratedProject, type ProjectLimits } from "@/features/action/project-output";
import type { ProposedWeek, WeeklyWeekView } from "@/features/action/weekly-types";

export type MergeTask = {
  id: string;
  title: string;
  status: "todo" | "doing" | "done";
  weekNumber: number;
  hours: number;
  kind: "core" | "stretch";
  sortOrder: number;
  goal: string;
};

export type MergeLimits = {
  hoursPerWeek: number;
  totalWeeks: number;
  budgetUsd: number;
  materials: { item: string; cost: number }[];
  targetSkillIds: string[];
  title: string;
  summary: string;
  why: string;
  deliverable: string;
  safetyNote: string;
};

export type MergedTask = {
  id: string | null;
  title: string;
  status: "todo" | "done";
  weekNumber: number;
  hours: number;
  kind: "core" | "stretch";
  goal: string;
  kept: boolean;
};

export type MergeSuccess = {
  ok: true;
  tasks: MergedTask[];
  project: GeneratedProject;
  weeks: WeeklyWeekView[];
};

export type MergeFailure = { ok: false; errors: string[] };

function countError(week: number, count: number): string | null {
  if (count < 2 || count > 5) return `Week ${week} has ${count} tasks. Keep 2 to 5.`;
  return null;
}

function viewTask(task: MergedTask, index: number): WeeklyWeekView["tasks"][number] {
  return {
    id: task.id ?? `new-${task.weekNumber}-${index}`,
    title: task.title,
    status: task.status,
    kind: task.kind,
    hours: task.hours,
  };
}

/** The weeks a student has now, including weeks that have no tasks yet. */
export function weeksFromTasks(tasks: readonly MergeTask[], totalWeeks: number): WeeklyWeekView[] {
  const weeks: WeeklyWeekView[] = [];
  for (let week = 1; week <= totalWeeks; week += 1) {
    const rows = tasks.filter((task) => task.weekNumber === week).sort((left, right) => left.sortOrder - right.sortOrder);
    weeks.push({
      weekNumber: week,
      goal: rows[0]?.goal || "This week.",
      tasks: rows.map((task) => ({
        id: task.id,
        title: task.title,
        status: task.status,
        kind: task.kind,
        hours: task.hours,
      })),
    });
  }
  return weeks;
}

export function mergeRemaining(
  existing: readonly MergeTask[],
  proposal: readonly ProposedWeek[],
  limits: MergeLimits,
): MergeSuccess | MergeFailure {
  const errors: string[] = [];
  const seen = new Set<number>();
  for (const week of proposal) {
    if (week.week_number < 1 || week.week_number > limits.totalWeeks) {
      errors.push(`Week ${week.week_number} is outside 1 to ${limits.totalWeeks}.`);
      continue;
    }
    if (seen.has(week.week_number)) errors.push(`Week ${week.week_number} is listed twice.`);
    seen.add(week.week_number);
  }

  const built: { goal: string; tasks: MergedTask[] }[] = [];
  for (let week = 1; week <= limits.totalWeeks; week += 1) {
    const rows = existing.filter((task) => task.weekNumber === week).sort((left, right) => left.sortOrder - right.sortOrder);
    const locked = rows.filter((task) => task.status === "done");
    const open = rows.some((task) => task.status !== "done");
    const frozen = locked.length > 0 && !open;
    const proposed = proposal.find((item) => item.week_number === week);
    if (frozen) {
      if (proposed && proposed.tasks.length > 0) {
        errors.push(`Week ${week} is finished and cannot change.`);
        continue;
      }
      const goal = locked[0]?.goal || "Finished.";
      built.push({
        goal,
        tasks: locked.map((task) => ({
          id: task.id,
          title: task.title,
          status: "done",
          weekNumber: week,
          hours: task.hours,
          kind: task.kind,
          goal: task.goal,
          kept: true,
        })),
      });
      const count = countError(week, locked.length);
      if (count) errors.push(count);
      continue;
    }
    if (!proposed) {
      errors.push(`Week ${week} is missing from the new plan.`);
      continue;
    }
    for (const task of proposed.tasks) {
      if (toTenths(task.hours) == null) errors.push(`Week ${week} has a task whose hours are not a tenth of an hour.`);
    }
    const tasks: MergedTask[] = locked.map((task) => ({
      id: task.id,
      title: task.title,
      status: "done" as const,
      weekNumber: week,
      hours: task.hours,
      kind: task.kind,
      goal: task.goal,
      kept: true,
    }));
    for (const task of proposed.tasks) {
      tasks.push({
        id: null,
        title: task.title,
        status: "todo",
        weekNumber: week,
        hours: task.hours,
        kind: task.kind,
        goal: proposed.goal,
        kept: false,
      });
    }
    built.push({ goal: proposed.goal, tasks });
    const count = countError(week, tasks.length);
    if (count) errors.push(count);
  }

  for (const task of existing) {
    if (task.status === "done" && task.weekNumber > limits.totalWeeks) {
      errors.push("Finished tasks cannot change.");
    }
  }
  if (errors.length > 0) return { ok: false, errors };

  const merged = built.flatMap((week) => week.tasks);
  const project: GeneratedProject = {
    target_skill_ids: limits.targetSkillIds.map((skillId) => ({
      skill_id: skillId,
      reason: "Kept from the accepted project.",
    })),
    title: limits.title,
    summary: limits.summary,
    why: limits.why,
    deliverable: limits.deliverable,
    style_notes: {
      spec: "Kept.",
      plan: "Kept.",
      share: "Kept.",
      framing: "Kept.",
      pacing: "Kept.",
    },
    materials: limits.materials,
    safety_note: limits.safetyNote.trim() || "Ask before you use a tool you have not used before.",
    weeks: built.map((week) => ({
      goal: week.goal,
      tasks: week.tasks.map((task) => ({ title: task.title, hours: task.hours })),
    })),
  };
  const fitLimits: ProjectLimits = {
    hoursPerWeek: limits.hoursPerWeek,
    totalWeeks: limits.totalWeeks,
    budgetUsd: limits.budgetUsd,
    allowedSkillIds: limits.targetSkillIds,
  };
  const fit = checkProject(project, fitLimits);
  if (fit.length > 0) return { ok: false, errors: fit };

  return {
    ok: true,
    tasks: merged,
    project,
    weeks: built.map((week, index) => ({
      weekNumber: index + 1,
      goal: week.goal,
      tasks: week.tasks.map((task, taskIndex) => viewTask(task, taskIndex)),
    })),
  };
}
