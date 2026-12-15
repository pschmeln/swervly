import { z } from "zod";
import { BUDGET_USD, HOURS_PER_WEEK, TOTAL_WEEKS } from "@/features/action/setup-rules";

const hourTenth = (value: number) => {
  if (!Number.isFinite(value)) return false;
  const tenths = Math.round(value * 10);
  return Math.abs(value * 10 - tenths) <= 1e-6;
};

const line = (max: number) =>
  z
    .string()
    .trim()
    .min(1)
    .max(max)
    .refine((value) => !/[\r\n]/.test(value), { error: "Use a single line." });

export const CheckinInput = z
  .object({
    planId: z.uuid(),
    weekNumber: z.number().int().min(1).max(16),
    difficulty: z.enum(["too_easy", "about_right", "too_hard"]),
    hoursSpent: z
      .number()
      .min(0)
      .max(80)
      .refine(hourTenth, { error: "Use tenths of an hour." }),
    note: z.string().trim().max(2000).optional(),
  })
  .strict();
export type CheckinInput = z.infer<typeof CheckinInput>;

export const ChatInput = z
  .object({
    planId: z.uuid(),
    content: z.string().trim().min(1).max(4000),
  })
  .strict();
export type ChatInput = z.infer<typeof ChatInput>;

export const ReplanInput = z
  .object({
    planId: z.uuid(),
    offer: z.enum(["add_more", "lighten", "catch_up", "finish_early", "timeframe"]),
    hoursPerWeek: z.number().int().min(HOURS_PER_WEEK.min).max(HOURS_PER_WEEK.max).optional(),
    totalWeeks: z.number().int().min(TOTAL_WEEKS.min).max(TOTAL_WEEKS.max).optional(),
    budgetUsd: z.number().int().min(BUDGET_USD.min).max(BUDGET_USD.max).optional(),
  })
  .strict()
  .superRefine((value, context) => {
    if (value.offer !== "timeframe") return;
    if (value.hoursPerWeek == null || value.totalWeeks == null || value.budgetUsd == null) {
      context.addIssue({ code: "custom", message: "Enter hours, weeks, and a budget.", path: ["hoursPerWeek"] });
    }
  });
export type ReplanInput = z.infer<typeof ReplanInput>;

const ProposedTaskInput = z
  .object({
    title: line(200),
    hours: z
      .number()
      .gt(0)
      .lte(20)
      .refine(hourTenth, { error: "Use tenths of an hour." }),
    kind: z.enum(["core", "stretch"]),
  })
  .strict();

const ProposedWeekInput = z
  .object({
    week_number: z.number().int().min(1).max(16),
    goal: line(200),
    tasks: z.array(ProposedTaskInput).max(5),
  })
  .strict();

export const AcceptReplanInput = z
  .object({
    planId: z.uuid(),
    hoursPerWeek: z.number().int().min(HOURS_PER_WEEK.min).max(HOURS_PER_WEEK.max),
    totalWeeks: z.number().int().min(TOTAL_WEEKS.min).max(TOTAL_WEEKS.max),
    budgetUsd: z.number().int().min(BUDGET_USD.min).max(BUDGET_USD.max),
    weeks: z.array(ProposedWeekInput).max(16),
  })
  .strict();
export type AcceptReplanInput = z.infer<typeof AcceptReplanInput>;
