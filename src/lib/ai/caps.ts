import type { ModelJob } from "./models";
import { AiInputTooLargeError } from "./errors";

export const AI_FEATURES = ["project_gen", "project_replan", "project_chat", "resume_bullets", "advisor_chat"] as const;
export type AiFeature = (typeof AI_FEATURES)[number];

const DAY_SECONDS = 24 * 60 * 60;
const WEEK_SECONDS = 7 * DAY_SECONDS;

export type Cap = {
  limit: number;
  /** Sliding window in seconds, or null for a cap that never resets (counted per scope). */
  windowSeconds: number | null;
  /** Count by scope_id (the plan id) instead of across all of the user's calls. */
  perScope: boolean;
  /**
   * A second, per-user limit across all scopes, checked in the same locked batch. It stops a
   * per-scope cap from being reset by passing a new scope id.
   */
  backstop?: { limit: number; windowSeconds: number };
};

/** D7. Per student, except advisor_chat which is per advisor. */
export const CAPS: Record<AiFeature, Cap> = {
  project_gen: { limit: 5, windowSeconds: WEEK_SECONDS, perScope: false },
  project_replan: { limit: 3, windowSeconds: WEEK_SECONDS, perScope: false },
  project_chat: { limit: 30, windowSeconds: DAY_SECONDS, perScope: false },
  resume_bullets: { limit: 3, windowSeconds: null, perScope: true, backstop: { limit: 10, windowSeconds: WEEK_SECONDS } },
  advisor_chat: { limit: 50, windowSeconds: DAY_SECONDS, perScope: false },
};

export type Budget = {
  /**
   * Most tokens the model may write per model step. A plain call is one step; an aiStream call
   * with tools can take up to MAX_TOOL_STEPS steps, each with this limit.
   */
  maxOutputTokens: number;
  /**
   * Most characters of student text plus history (prompt or messages) per call. Tool results added
   * between steps are not counted here; tools must cap their own result size (P7/P8).
   */
  maxInputChars: number;
};

/** Cost limits per call, on top of the call counts in CAPS. */
export const BUDGETS: Record<AiFeature, Budget> = {
  project_gen: { maxOutputTokens: 8_000, maxInputChars: 12_000 },
  project_replan: { maxOutputTokens: 6_000, maxInputChars: 12_000 },
  project_chat: { maxOutputTokens: 1_500, maxInputChars: 16_000 },
  resume_bullets: { maxOutputTokens: 1_000, maxInputChars: 8_000 },
  advisor_chat: { maxOutputTokens: 3_000, maxInputChars: 24_000 },
};

/** The system prompt is written by us; this only guards against a bug sending something huge. */
export const MAX_SYSTEM_CHARS = 16_000;
/** One chat message, so a single paste can't use the whole history budget. */
export const MAX_MESSAGE_CHARS = 4_000;
/** Most history messages sent in one chat call, after trimming. */
export const MAX_HISTORY_MESSAGES = 40;

export const OBJECT_TIMEOUT_MS = 60_000;
export const STREAM_TIMEOUT_MS = 180_000;

/** The default model job for each feature (callers may override with `model`). */
export const FEATURE_JOB: Record<AiFeature, ModelJob> = {
  project_gen: "project",
  project_replan: "project",
  resume_bullets: "project",
  project_chat: "chat",
  advisor_chat: "advisor",
};

export type ChatMessage = { role: "user" | "assistant"; content: string };

/** aiObject: the prompt must fit as is. Nothing is trimmed from a one-shot request. */
export function assertObjectInputFits(feature: AiFeature, system: string, prompt: string): void {
  if (system.length > MAX_SYSTEM_CHARS || prompt.length === 0 || prompt.length > BUDGETS[feature].maxInputChars) {
    throw new AiInputTooLargeError();
  }
}

/**
 * aiStream: keep the newest messages that fit the feature's input limit and MAX_HISTORY_MESSAGES,
 * and start the kept history on a user message. Refuses when the newest message is not the
 * student's, is empty, or is too long on its own.
 */
export function fitHistory(feature: AiFeature, system: string, messages: readonly ChatMessage[]): ChatMessage[] {
  const newest = messages.at(-1);
  if (
    system.length > MAX_SYSTEM_CHARS ||
    !newest ||
    newest.role !== "user" ||
    newest.content.length === 0 ||
    newest.content.length > Math.min(MAX_MESSAGE_CHARS, BUDGETS[feature].maxInputChars)
  ) {
    throw new AiInputTooLargeError();
  }
  const kept: ChatMessage[] = [];
  let used = 0;
  for (let i = messages.length - 1; i >= 0 && kept.length < MAX_HISTORY_MESSAGES; i--) {
    const message = messages[i];
    if (used + message.content.length > BUDGETS[feature].maxInputChars) break;
    used += message.content.length;
    kept.unshift({ role: message.role, content: message.content });
  }
  while (kept[0]?.role === "assistant") kept.shift();
  return kept;
}
