/**
 * Model ids (contract 1a, D6). Each job has a primary and a fallback, sent together as OpenRouter's
 * model list so one provider's outage doesn't stop the feature. Every id must have a zero-retention
 * endpoint on OpenRouter with structured output and tool calls. Recheck before changing.
 */
export const MODELS = {
  project: { primary: "anthropic/claude-sonnet-5.5", fallback: "moonshotai/kimi-k3.1-pro" },
  chat: { primary: "anthropic/claude-haiku-5.5", fallback: "deepseek/deepseek-v4.1-flash" },
  advisor: { primary: "anthropic/claude-sonnet-5.5", fallback: "x-ai/grok-4.7" },
} as const;

export type ModelJob = keyof typeof MODELS;

/** The model list OpenRouter receives for a job: primary first, then the fallback. */
export function modelList(job: ModelJob): [string, string] {
  return [MODELS[job].primary, MODELS[job].fallback];
}
