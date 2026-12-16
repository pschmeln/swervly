import "server-only";
import { AiUnavailableError } from "./errors";

/**
 * Which provider a call goes to, and its key. Keys exist only in Production; Preview and local runs
 * have none, and AI features show AI_UNAVAILABLE_MESSAGE there. Read at call time only, never at
 * import or build time.
 *
 * Order (Dec 15, 2026): Infix (INFIXSPEED_API_KEY, free tokens) first, then OpenRouter
 * (OPENROUTER_API_KEY). Infix is skipped while it is paused (see pauseInfix). To stop using Infix
 * for good, remove INFIXSPEED_API_KEY in Vercel and redeploy.
 */
export type AiRoute = { provider: "infix" | "openrouter"; apiKey: string };

/** How long Infix is skipped after a failed call (any failure; its free tokens may be used up). */
export const INFIX_PAUSE_MS = 30 * 60_000;

let infixPausedUntil = 0;

/** Skips Infix in this server instance for INFIX_PAUSE_MS (its free tokens may be used up). */
export function pauseInfix(now = Date.now()): void {
  infixPausedUntil = now + INFIX_PAUSE_MS;
}

/** Tests only. */
export function resetInfixPause(): void {
  infixPausedUntil = 0;
}

export function infixKey(now = Date.now()): string | null {
  const key = process.env.INFIXSPEED_API_KEY?.trim();
  return key && now >= infixPausedUntil ? key : null;
}

export function openRouterKeyOrNull(): string | null {
  return process.env.OPENROUTER_API_KEY?.trim() || null;
}

export function openRouterKey(): string {
  const key = openRouterKeyOrNull();
  if (!key) throw new AiUnavailableError();
  return key;
}

/** The provider for the next call: Infix when it has a key and isn't paused, else OpenRouter. */
export function aiRoute(): AiRoute {
  const infix = infixKey();
  if (infix) return { provider: "infix", apiKey: infix };
  return { provider: "openrouter", apiKey: openRouterKey() };
}

/** For pages that want to hide an AI button instead of showing the unavailable message. */
export function aiAvailable(): boolean {
  return Boolean(process.env.INFIXSPEED_API_KEY?.trim() || openRouterKeyOrNull());
}
