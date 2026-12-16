import { z } from "zod";

/** Anchors under the 1–5 scale. Same order as the personality quiz control. */
export const SKILL_RATING_ANCHORS = [
  "Never used it",
  "Seen it in class",
  "Can do it with help",
  "Can do it on my own",
  "Could teach it",
] as const;

export const BUDGET_PRESETS = [0, 25, 50, 100, 250, 500] as const;

export const HOURS_PER_WEEK = { min: 1, max: 20 } as const;
export const TOTAL_WEEKS = { min: 2, max: 16 } as const;
/** Up to $500 since 0017 (Dec 15, 2026). */
export const BUDGET_USD = { min: 0, max: 500 } as const;

export type SkillRatingValue = 1 | 2 | 3 | 4 | 5;
export type SetupStep = 1 | 2 | 3;

export type SetupSkillView = {
  skillId: string;
  name: string;
  family: string;
  description: string;
  rating: SkillRatingValue | null;
};

export type PlanSetupView = {
  available: boolean;
  direction: {
    nodeId: string;
    title: string;
    level: "specialization" | "occupation";
  } | null;
  draft: {
    id: string;
    goalNodeId: string;
    hoursPerWeek: number | null;
    totalWeeks: number | null;
    budgetUsd: number | null;
  } | null;
  skills: SetupSkillView[];
  resumeStep: SetupStep;
  finished: boolean;
  /** Any active plan, including an old-style (legacy) one. The page shows it as "Current plan". */
  hasActivePlan: boolean;
  /** An active skill project. Only this hides "Generate a project": accepting archives a legacy plan. */
  hasActiveProject: boolean;
};

export const SetupDirectionInput = z.object({}).strict();
export type SetupDirectionInput = z.infer<typeof SetupDirectionInput>;

export const SetupTimeframeInput = z
  .object({
    hoursPerWeek: z.number().int().min(HOURS_PER_WEEK.min).max(HOURS_PER_WEEK.max),
    totalWeeks: z.number().int().min(TOTAL_WEEKS.min).max(TOTAL_WEEKS.max),
    budgetUsd: z.number().int().min(BUDGET_USD.min).max(BUDGET_USD.max),
  })
  .strict();
export type SetupTimeframeInput = z.infer<typeof SetupTimeframeInput>;

export const SetupRatingsInput = z
  .object({
    ratings: z
      .array(
        z
          .object({
            // Direction skills ("sk:circuit-analysis") and older O*NET skills ("onet:2.A.1.e").
            skillId: z.string().trim().regex(/^(sk:[a-z0-9-]+|onet:[0-9A-Za-z.]+)$/),
            rating: z.number().int().min(1).max(5),
          })
          .strict(),
      )
      .max(40),
    finish: z.boolean().optional(),
  })
  .strict();
export type SetupRatingsInput = z.infer<typeof SetupRatingsInput>;

export function isBudgetPreset(value: number): boolean {
  return (BUDGET_PRESETS as readonly number[]).includes(value);
}

export function timeframeTotal(hoursPerWeek: number, totalWeeks: number, budgetUsd: number): string {
  return `≈ ${hoursPerWeek * totalWeeks} hours over ${totalWeeks} weeks, up to $${budgetUsd}.`;
}

export function skillsComplete(skills: readonly { rating: number | null }[]): boolean {
  return skills.length > 0 && skills.every((skill) => skill.rating != null);
}

/** First incomplete step. A finished setup stays on step 3 with finished set. */
export function setupResume(input: {
  hasDirection: boolean;
  draftGoalNodeId: string | null;
  directionNodeId: string | null;
  timeframeSaved: boolean;
  skills: readonly { rating: number | null }[];
}): { step: SetupStep; finished: boolean } {
  const confirmed =
    input.hasDirection && input.draftGoalNodeId != null && input.draftGoalNodeId === input.directionNodeId;
  if (!confirmed) return { step: 1, finished: false };
  if (!input.timeframeSaved) return { step: 2, finished: false };
  if (!skillsComplete(input.skills)) return { step: 3, finished: false };
  return { step: 3, finished: true };
}

export function groupSkillsByFamily(skills: readonly SetupSkillView[]): { family: string; skills: SetupSkillView[] }[] {
  const groups: { family: string; skills: SetupSkillView[] }[] = [];
  for (const skill of skills) {
    const group = groups.find((item) => item.family === skill.family);
    if (group) group.skills.push(skill);
    else groups.push({ family: skill.family, skills: [skill] });
  }
  return groups;
}

export function ratingValue(value: unknown): SkillRatingValue | null {
  const number = typeof value === "number" ? value : typeof value === "string" && value.trim() !== "" ? Number(value) : Number.NaN;
  if (number === 1 || number === 2 || number === 3 || number === 4 || number === 5) return number;
  return null;
}

export function wholeNumber(value: unknown): number | null {
  if (typeof value === "number" && Number.isInteger(value)) return value;
  if (typeof value === "string" && /^-?\d+$/.test(value)) return Number(value);
  return null;
}

export function unavailableSetup(): PlanSetupView {
  return {
    available: false,
    direction: null,
    draft: null,
    skills: [],
    resumeStep: 1,
    finished: false,
    hasActivePlan: false,
    hasActiveProject: false,
  };
}
