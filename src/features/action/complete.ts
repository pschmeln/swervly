/**
 * Project completion rules (Z7). Resume bullets may only keep numbers the student wrote.
 * A skill rating moves up by one and stops at that skill's target level.
 */
import { z } from "zod";
import { OCCUPATION_SKILLS } from "@/content/occupation-skills";
import { ACTION_HREF } from "@/features/action-ui/paths";

export const RESUME_CAP_MESSAGE =
  "You've used your resume bullet generations for this project. You can still edit the ones you have.";

export const NEXT_PROJECT_HREF = `${ACTION_HREF}?step=2`;

const NUMBER_SOURCE =
  "(?<![A-Za-z0-9])(?:\\$?\\d{1,3}(?:,\\d{3})+(?:\\.\\d+)?|\\$?\\d+(?:\\.\\d+)?)(?:st|nd|rd|th|%)?(?![A-Za-z0-9])";

function numberPattern(): RegExp {
  return new RegExp(NUMBER_SOURCE, "gi");
}

export const FinishInput = z
  .object({
    planId: z.uuid(),
    built: z.string().trim().min(1).max(2000),
    measured: z.string().trim().max(500),
    hardest: z.string().trim().min(1).max(2000),
    link: z
      .string()
      .trim()
      .max(500)
      .refine((value) => value === "" || /^https?:\/\/\S+$/i.test(value), "Enter a link that starts with http:// or https://."),
  })
  .strict();
export type FinishInput = z.infer<typeof FinishInput>;

export const BulletPlanInput = z.object({ planId: z.uuid() }).strict();
export type BulletPlanInput = z.infer<typeof BulletPlanInput>;

export const SaveBulletsInput = z
  .object({
    planId: z.uuid(),
    bullets: z.array(z.string().trim().min(1).max(500)).length(3),
  })
  .strict();
export type SaveBulletsInput = z.infer<typeof SaveBulletsInput>;

export const ServiceFeedbackInput = z
  .object({
    planId: z.uuid(),
    rating: z.number().int().min(1).max(5),
    worked: z.string().trim().max(2000),
    change: z.string().trim().max(2000),
    okToContact: z.boolean(),
  })
  .strict();
export type ServiceFeedbackInput = z.infer<typeof ServiceFeedbackInput>;

export const resumeBulletSchema = z
  .object({
    bullets: z.array(z.string().trim().min(1).max(500)).length(3),
  })
  .strict();

export type CompletionAnswers = {
  built: string;
  measured: string;
  hardest: string;
  link: string;
};

export type PastProject = {
  planId: string;
  title: string;
  completedAt: string | null;
  bullets: string[];
};

export type ActiveFinish = {
  planId: string;
  title: string;
  completed: boolean;
  built: string;
  measured: string;
  hardest: string;
  link: string;
  bullets: string[];
  feedback: "open" | "saved" | "skipped";
};

export type ProjectFinishState = {
  active: ActiveFinish | null;
  past: PastProject[];
};

export function answersText(answers: CompletionAnswers): string {
  return [answers.built, answers.measured, answers.hardest, answers.link].join("\n");
}

function numberKey(token: string): string {
  return token.replace(/[$,%]/g, "").replace(/(?:st|nd|rd|th)$/i, "");
}

function tokens(text: string): string[] {
  return [...text.matchAll(numberPattern())].map((match) => match[0]);
}

/** Number tokens in the bullet whose digits are not in the student's answers. */
export function numbersMissingFromAnswers(bullet: string, answers: string): string[] {
  const allowed = new Set(tokens(answers).map(numberKey));
  const missing: string[] = [];
  for (const token of tokens(bullet)) {
    if (!allowed.has(numberKey(token)) && !missing.includes(token)) missing.push(token);
  }
  return missing;
}

export function numberErrors(bullets: readonly string[], answers: string): string[] {
  const errors: string[] = [];
  bullets.forEach((bullet, index) => {
    for (const token of numbersMissingFromAnswers(bullet, answers)) {
      errors.push(`Bullet ${index + 1} contains ${token}, which is not in the student's answers.`);
    }
  });
  return errors;
}

/** Drop any number the answers do not contain. The rest of the bullet stays. */
export function stripNumbersNotInAnswers(bullet: string, answers: string): string {
  const allowed = new Set(tokens(answers).map(numberKey));
  const stripped = bullet
    .replace(numberPattern(), (token) => (allowed.has(numberKey(token)) ? token : ""))
    .replace(/[ \t]{2,}/g, " ")
    .replace(/\s+([,.;:])/g, "$1")
    .replace(/\(\s*\)/g, "")
    .trim();
  return stripped || "Completed the project work.";
}

export function stripBulletNumbers(bullets: readonly string[], answers: string): string[] {
  return bullets.map((bullet) => stripNumbersNotInAnswers(bullet, answers));
}

export function skillTargetLevel(occupationId: string | null, skillId: string): number {
  if (!occupationId) return 5;
  const link = OCCUPATION_SKILLS[occupationId]?.find((item) => item.skillId === skillId);
  return link?.targetLevel ?? 5;
}

/** One step up, never past the target, and never lower than the rating the student already has. */
export function raisedSkillRating(current: number | null, targetLevel: number): number {
  const cap = Math.min(5, Math.max(1, Math.trunc(targetLevel)));
  if (current == null || current < 1) return 1;
  if (current >= cap) return Math.min(5, current);
  return current + 1;
}
