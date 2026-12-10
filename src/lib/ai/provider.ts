import { createOpenRouter } from "@openrouter/ai-sdk-provider";
import { modelList, type ModelJob } from "./models";

/**
 * Routing every request must carry (D6). zdr: only zero-data-retention endpoints.
 * data_collection: "deny": no provider that may store or train on prompts. Both are sent because
 * data_collection alone still allows endpoints that aren't zero-retention.
 */
export const PRIVACY_ROUTING = { zdr: true, data_collection: "deny" } as const;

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
