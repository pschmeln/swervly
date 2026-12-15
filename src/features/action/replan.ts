/**
 * One schedule rewrite. The model is called only through aiObject.
 * A failed fit check is sent back once.
 */
import { z } from "zod";
import { TIMEFRAME_MESSAGE } from "@/features/action/generate";
import { formatIssues, toTenths } from "@/features/action/project-output";
import { buildReplanPrompt, buildReplanRetry, REPLAN_SYSTEM, type ReplanPromptInput } from "@/features/action/prompts/replan";
import { REPLAN_CAP_MESSAGE, type ProposedWeek } from "@/features/action/weekly-types";
import { ApiError } from "@/lib/api";
import { aiObject } from "@/lib/ai/client";
import { AiCapError } from "@/lib/ai/errors";

const line = (max: number) =>
  z
    .string()
    .trim()
    .min(1)
    .max(max)
    .refine((value) => !/[\r\n]/.test(value), { error: "Use a single line." });

function replanSchema(totalWeeks: number) {
  return z
    .object({
      weeks: z
        .array(
          z
            .object({
              week_number: z.number().int().min(1).max(totalWeeks),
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
                      kind: z.enum(["core", "stretch"]),
                    })
                    .strict(),
                )
                .max(5),
            })
            .strict(),
        )
        .max(totalWeeks),
    })
    .strict();
}

export type RewriteInput = ReplanPromptInput & {
  userId: string;
  planId: string;
};

/** Ask for remaining weeks, then keep the first result that passes `validate`. */
export async function planRewrite(input: RewriteInput, validate: (weeks: ProposedWeek[]) => string[]): Promise<ProposedWeek[]> {
  const schema = replanSchema(input.totalWeeks);
  const base = buildReplanPrompt(input);
  let prompt = base;
  try {
    for (let attempt = 0; attempt < 2; attempt += 1) {
      const raw = await aiObject({
        feature: "project_replan",
        userId: input.userId,
        scopeId: input.planId,
        schema,
        system: REPLAN_SYSTEM,
        prompt,
      });
      const parsed = schema.safeParse(raw);
      if (!parsed.success) {
        prompt = buildReplanRetry(base, formatIssues(parsed.error));
        continue;
      }
      const errors = validate(parsed.data.weeks);
      if (errors.length === 0) return parsed.data.weeks;
      prompt = buildReplanRetry(base, errors);
    }
  } catch (error) {
    if (error instanceof AiCapError) {
      throw new ApiError(429, "ai_cap_reached", REPLAN_CAP_MESSAGE);
    }
    throw error;
  }
  throw new ApiError(422, "project_unfit", TIMEFRAME_MESSAGE);
}
