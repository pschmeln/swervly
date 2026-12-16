/**
 * One project generation. The model is called only through aiObject.
 * A failed fit check is sent back once. A second failure becomes the timeframe message.
 */
import { aiObject } from "@/lib/ai/client";
import { AiCapError } from "@/lib/ai/errors";
import { ApiError } from "@/lib/api";
import { buildProjectPrompt, buildRetryPrompt, PROJECT_SYSTEM, type ProjectPromptInput } from "@/features/action/prompts/project";
import {
  checkProject,
  formatIssues,
  projectSchema,
  projectShapeSchema,
  tidyProject,
  type GeneratedProject,
  type ProjectLimits,
} from "@/features/action/project-output";

export const TIMEFRAME_MESSAGE = "Couldn't fit a project in that timeframe. Try more weeks or hours.";
export const PROJECT_CAP_MESSAGE = "You've used your project generations for this week. Try again later.";

export type ProjectBrief = ProjectPromptInput & {
  userId: string;
  planId: string;
};

function limitsOf(brief: ProjectBrief): ProjectLimits {
  return {
    hoursPerWeek: brief.hoursPerWeek,
    totalWeeks: brief.totalWeeks,
    budgetUsd: brief.budgetUsd,
    allowedSkillIds: brief.gaps.map((skill) => skill.skillId),
  };
}

export async function generateProject(brief: ProjectBrief): Promise<GeneratedProject> {
  const limits = limitsOf(brief);
  const schema = projectSchema(limits);
  const base = buildProjectPrompt(brief);
  let prompt = base;
  try {
    for (let attempt = 0; attempt < 2; attempt += 1) {
      // The model gets the structure only; the limits are checked here so a miss is retried with reasons.
      const raw = await aiObject({
        feature: "project_gen",
        userId: brief.userId,
        scopeId: brief.planId,
        schema: projectShapeSchema(),
        system: PROJECT_SYSTEM,
        prompt,
      });
      const parsed = schema.safeParse(tidyProject(raw));
      const errors = parsed.success ? checkProject(parsed.data, limits) : formatIssues(parsed.error);
      if (parsed.success && errors.length === 0) return parsed.data;
      prompt = buildRetryPrompt(base, errors);
    }
  } catch (error) {
    if (error instanceof AiCapError) {
      throw new ApiError(429, "ai_cap_reached", PROJECT_CAP_MESSAGE);
    }
    throw error;
  }
  throw new ApiError(422, "project_unfit", TIMEFRAME_MESSAGE);
}
