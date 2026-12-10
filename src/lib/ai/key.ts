import "server-only";
import { AiUnavailableError } from "./errors";

/**
 * The OpenRouter key. It exists only in Production; Preview and local runs have none, and AI
 * features show AI_UNAVAILABLE_MESSAGE there. Read at call time only, never at import or build
 * time, and only from OPENROUTER_API_KEY: there is no other key to fall back to.
 */
export function openRouterKey(): string {
  const key = process.env.OPENROUTER_API_KEY?.trim();
  if (!key) throw new AiUnavailableError();
  return key;
}

/** For pages that want to hide an AI button instead of showing the unavailable message. */
export function aiAvailable(): boolean {
  return Boolean(process.env.OPENROUTER_API_KEY?.trim());
}
