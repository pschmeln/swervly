/**
 * Three resume bullets through aiObject only. A number that is not in the answers is sent back once, then removed.
 */
import { aiObject } from "@/lib/ai/client";
import { AiCapError, AiFailedError } from "@/lib/ai/errors";
import {
  answersText,
  numberErrors,
  resumeBulletSchema,
  stripBulletNumbers,
  type CompletionAnswers,
} from "@/features/action/complete";
import { buildResumePrompt, buildResumeRetryPrompt, RESUME_SYSTEM, type ResumePromptInput } from "@/features/action/prompts/resume";

export async function writeResumeBullets(input: ResumePromptInput & { userId: string; planId: string; answers: CompletionAnswers }): Promise<string[]> {
  const answers = answersText(input.answers);
  const base = buildResumePrompt(input);
  const first = await ask(input.userId, input.planId, base);
  const missing = numberErrors(first, answers);
  if (missing.length === 0) return first;
  try {
    const second = await ask(input.userId, input.planId, buildResumeRetryPrompt(base, missing));
    return numberErrors(second, answers).length === 0 ? second : stripBulletNumbers(second, answers);
  } catch (error) {
    if (error instanceof AiCapError || error instanceof AiFailedError) return stripBulletNumbers(first, answers);
    throw error;
  }
}

async function ask(userId: string, planId: string, prompt: string): Promise<string[]> {
  const raw = await aiObject({
    feature: "resume_bullets",
    userId,
    scopeId: planId,
    schema: resumeBulletSchema,
    system: RESUME_SYSTEM,
    prompt,
  });
  return resumeBulletSchema.parse(raw).bullets;
}
