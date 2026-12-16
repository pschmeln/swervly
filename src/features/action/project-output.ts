/**
 * Model output for a generated project, plus the server checks that run after it.
 * Zod checks the shape. The checks below decide whether the plan actually fits.
 */
import { z } from "zod";
import { BUDGET_USD } from "@/features/action/setup-rules";

const line = (max: number) =>
  z
    .string()
    .trim()
    .min(1)
    .max(max)
    .refine((value) => !/[\r\n]/.test(value), { error: "Use a single line." });

const hasLink = (value: string) => /https?:\/\//i.test(value) || /\bwww\./i.test(value);

const HAZARDS: readonly { label: string; pattern: RegExp }[] = [
  { label: "mains", pattern: /\bmains\b/i },
  { label: "120V", pattern: /\b120\s*v\b/i },
  { label: "240V", pattern: /\b240\s*v\b/i },
  { label: "AC", pattern: /\bAC\b/i },
  { label: "high voltage", pattern: /\bhigh\s+voltage\b/i },
];

export type GeneratedProject = {
  target_skill_ids: { skill_id: string; reason: string }[];
  title: string;
  summary: string;
  why: string;
  deliverable: string;
  style_notes: {
    spec: string;
    plan: string;
    share: string;
    framing: string;
    pacing: string;
  };
  materials: { item: string; cost: number }[];
  safety_note: string;
  weeks: { goal: string; tasks: { title: string; hours: number }[] }[];
};

export type ProjectLimits = {
  hoursPerWeek: number;
  totalWeeks: number;
  budgetUsd: number;
  allowedSkillIds: readonly string[];
};

export function projectSchema(limits: ProjectLimits) {
  const allowed = new Set(limits.allowedSkillIds);
  return z
    .object({
      target_skill_ids: z
        .array(
          z
            .object({
              skill_id: z.string().refine((id) => allowed.has(id), { error: "Choose a skill from the top 6." }),
              reason: line(240),
            })
            .strict(),
        )
        .min(1)
        .max(3),
      title: line(120),
      summary: line(600),
      why: line(600),
      deliverable: line(400),
      style_notes: z
        .object({
          spec: line(200),
          plan: line(200),
          share: line(200),
          framing: line(200),
          pacing: line(200),
        })
        .strict(),
      materials: z
        .array(
          z
            .object({
              item: line(80).refine((item) => !hasLink(item), { error: "Materials cannot include links." }),
              cost: z.number().int().min(BUDGET_USD.min).max(BUDGET_USD.max),
            })
            .strict(),
        )
        .max(8),
      safety_note: line(400),
      weeks: z
        .array(
          z
            .object({
              goal: line(200),
              tasks: z
                .array(
                  z
                    .object({
                      title: line(200),
                      hours: z
                        .number()
                        .gt(0)
                        .lte(20)
                        .refine((hours) => toTenths(hours) != null, { error: "Use tenths of an hour." }),
                    })
                    .strict(),
                )
                .min(2)
                .max(5),
            })
            .strict(),
        )
        .min(limits.totalWeeks)
        .max(limits.totalWeeks),
    })
    .strict()
    .refine((project) => new Set(project.target_skill_ids.map((item) => item.skill_id)).size === project.target_skill_ids.length, {
      error: "List each target skill once.",
    });
}

/**
 * The structure only, for the model call (aiObject). The limits in projectSchema (one line,
 * lengths, top-6 skills, exact week count, tenths) are checked after the answer arrives, so a near
 * miss is sent back to the model with the reasons instead of failing the whole call.
 */
export function projectShapeSchema() {
  const text = z.string();
  return z.object({
    target_skill_ids: z.array(z.object({ skill_id: text, reason: text })),
    title: text,
    summary: text,
    why: text,
    deliverable: text,
    style_notes: z.object({ spec: text, plan: text, share: text, framing: text, pacing: text }),
    materials: z.array(z.object({ item: text, cost: z.number() })),
    safety_note: text,
    weeks: z.array(z.object({ goal: text, tasks: z.array(z.object({ title: text, hours: z.number() })) })),
  });
}

/** Every string with line breaks and repeated spaces collapsed, so "one line" never fails on a stray newline. */
export function tidyProject(value: unknown): unknown {
  if (typeof value === "string") return value.replace(/\s+/g, " ").trim();
  if (Array.isArray(value)) return value.map(tidyProject);
  if (value && typeof value === "object") {
    return Object.fromEntries(Object.entries(value).map(([key, item]) => [key, tidyProject(item)]));
  }
  return value;
}

/** Hours as tenths, or null when the value is not a positive tenth. */
export function toTenths(value: number): number | null {
  if (!Number.isFinite(value) || value <= 0) return null;
  const tenths = Math.round(value * 10);
  if (Math.abs(value * 10 - tenths) > 1e-6) return null;
  if (tenths > 200) return null;
  return tenths;
}

function hoursLabel(tenths: number): string {
  return (tenths / 10).toFixed(1);
}

function collectText(value: unknown, out: string[]): void {
  if (typeof value === "string") out.push(value);
  else if (Array.isArray(value)) {
    for (const item of value) collectText(item, out);
  } else if (value && typeof value === "object") {
    for (const item of Object.values(value)) collectText(item, out);
  }
}

export function formatIssues(error: z.ZodError): string[] {
  return error.issues.slice(0, 8).map((issue) => {
    const path = issue.path.join(".");
    return path ? `${path}: ${issue.message}` : issue.message;
  });
}

/** Fit checks that Zod does not own: hours, budget, week count, top-6 skills, and hazards. */
export function checkProject(project: GeneratedProject, limits: ProjectLimits): string[] {
  const errors: string[] = [];
  const allowed = new Set(limits.allowedSkillIds);
  if (project.weeks.length !== limits.totalWeeks) {
    const noun = project.weeks.length === 1 ? "week" : "weeks";
    errors.push(`The project has ${project.weeks.length} ${noun}. It needs ${limits.totalWeeks}.`);
  }

  let totalTenths = 0;
  const weekMax = limits.hoursPerWeek * 11;
  project.weeks.forEach((week, index) => {
    let weekTenths = 0;
    for (const task of week.tasks) {
      const tenths = toTenths(task.hours);
      if (tenths == null) {
        errors.push(`Week ${index + 1} has a task whose hours are not a tenth of an hour.`);
        continue;
      }
      weekTenths += tenths;
    }
    totalTenths += weekTenths;
    if (weekTenths > weekMax) {
      errors.push(`Week ${index + 1} is ${hoursLabel(weekTenths)} hours. The maximum for a week is ${hoursLabel(weekMax)}.`);
    }
  });
  const minimum = limits.hoursPerWeek * limits.totalWeeks * 8;
  if (totalTenths < minimum) {
    errors.push(
      `The tasks add up to ${hoursLabel(totalTenths)} hours. Use at least ${hoursLabel(minimum)} hours across ${limits.totalWeeks} weeks.`,
    );
  }

  const cost = project.materials.reduce((sum, item) => sum + item.cost, 0);
  if (limits.budgetUsd === 0 && project.materials.some((item) => item.cost !== 0)) {
    errors.push("A $0 budget means every material must cost $0.");
  } else if (cost > limits.budgetUsd) {
    errors.push(`Materials cost $${cost}, which is over the $${limits.budgetUsd} budget.`);
  }
  if (project.materials.some((item) => hasLink(item.item))) {
    errors.push("Materials cannot include links.");
  }

  for (const target of project.target_skill_ids) {
    if (!allowed.has(target.skill_id)) errors.push("A target skill is outside the top 6.");
  }
  if (project.target_skill_ids.length < 1 || project.target_skill_ids.length > 3) {
    errors.push("Choose 1 to 3 target skills.");
  }

  const text: string[] = [];
  collectText(project, text);
  const hit = HAZARDS.filter((hazard) => text.some((value) => hazard.pattern.test(value))).map((hazard) => hazard.label);
  if (hit.length > 0) {
    errors.push("Remove hazard wording: mains, 120V, 240V, AC, and high voltage.");
  }
  return errors;
}
