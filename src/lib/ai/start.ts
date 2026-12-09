import { z } from "zod";
import { CAPS, type AiFeature } from "./caps";
import { openRouterKey } from "./key";
import { reserveUsage, type UsageLease } from "./usage";

const ids = z.object({ userId: z.uuid(), scopeId: z.uuid().optional() });

/**
 * Every check that must pass before anything leaves the app, in this order:
 *   1. the key exists (AiUnavailableError),
 *   2. the ids are uuids and per-scope features have a scopeId (programming errors),
 *   3. the input fits the feature's budget (AiInputTooLargeError, via checkInput),
 *   4. a cap slot is reserved (AiCapError).
 * Only then does the caller send the request.
 */
export async function startCall(o: {
  feature: AiFeature;
  userId: string;
  scopeId?: string;
  checkInput: () => void;
}): Promise<{ apiKey: string; lease: UsageLease }> {
  const apiKey = openRouterKey();
  ids.parse({ userId: o.userId, scopeId: o.scopeId });
  if (CAPS[o.feature].perScope && !o.scopeId) throw new Error(`ai_scope_required:${o.feature}`);
  o.checkInput();
  const lease = await reserveUsage(o.userId, o.feature, o.scopeId);
  return { apiKey, lease };
}
