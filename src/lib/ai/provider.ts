import { APICallError } from "ai";
import { createOpenRouter } from "@openrouter/ai-sdk-provider";
import type { AiRoute } from "./key";
import { modelList, type ModelJob } from "./models";

/**
 * Routing every OpenRouter request must carry (D6). zdr: only zero-data-retention endpoints.
 * data_collection: "deny": no provider that may store or train on prompts. Both are sent because
 * data_collection alone still allows endpoints that aren't zero-retention.
 */
export const PRIVACY_ROUTING = { zdr: true, data_collection: "deny" } as const;

/**
 * Infix (InfiXspeed), used first while its free tokens last (Dec 15, 2026). It is an
 * OpenAI-compatible chat-completions API with one model for every job, so no fallback list and no
 * OpenRouter routing fields are sent. Infix has no zdr / data_collection setting: its retention
 * terms are whatever Peter's InfiXspeed agreement says.
 */
export const INFIX_BASE_URL = "https://api.infixspeed.com/v1";
export const INFIX_MODEL = "infix-v1-preview";

/**
 * The OpenRouter model for one call, built at call time from the key startCall returned. It sends
 * the job's [primary, fallback] model list and the privacy routing. extraBody is never set,
 * because it would override these fields.
 */
export function openRouterModel(apiKey: string, job: ModelJob) {
  const [primary, fallback] = modelList(job);
  const openrouter = createOpenRouter({ apiKey, compatibility: "strict" });
  return openrouter.chat(primary, {
    models: [primary, fallback],
    provider: { ...PRIVACY_ROUTING },
  });
}

/**
 * The Infix model. The OpenRouter provider package is reused only as an OpenAI-compatible client
 * (no new dependency): with no models, provider or plugins settings it sends a plain
 * chat-completions body to INFIX_BASE_URL.
 */
export function infixModel(apiKey: string) {
  const infix = createOpenRouter({ apiKey, baseURL: INFIX_BASE_URL, compatibility: "strict" });
  return infix.chat(INFIX_MODEL);
}

export function routeModel(route: AiRoute, job: ModelJob) {
  return route.provider === "infix" ? infixModel(route.apiKey) : openRouterModel(route.apiKey, job);
}

/**
 * Infix refused the call for its key, credit or rate limit (401, 402, 403, 429): its free tokens
 * may be used up, so the caller pauses Infix and uses OpenRouter. The SDK may wrap the error in a
 * RetryError, so its causes are checked too.
 */
export function isInfixLimitError(error: unknown): boolean {
  const seen = new Set<unknown>();
  const stack: unknown[] = [error];
  while (stack.length) {
    const e = stack.pop();
    if (!e || typeof e !== "object" || seen.has(e)) continue;
    seen.add(e);
    if (APICallError.isInstance(e) && [401, 402, 403, 429].includes(e.statusCode ?? 0)) return true;
    const { cause, errors, lastError } = e as { cause?: unknown; errors?: unknown[]; lastError?: unknown };
    stack.push(cause, lastError, ...(Array.isArray(errors) ? errors : []));
  }
  return false;
}
