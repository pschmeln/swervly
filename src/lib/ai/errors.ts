import { ApiError } from "@/lib/api";

/** What callers show when AI can't run in this environment (no key, e.g. Preview and local). */
export const AI_UNAVAILABLE_MESSAGE = "AI features aren't available here";

/**
 * A D7 cap was hit. retryAt is when the oldest counted call leaves the window, so the UI can say
 * "try again after X". It is null for caps with no time window (resume bullets per project).
 * handle() returns it to the browser as fields.retryAt (ISO string, or "" when there is none).
 */
export class AiCapError extends ApiError {
  readonly retryAt: Date | null;

  constructor(retryAt: Date | null) {
    super(
      429,
      "ai_cap_reached",
      retryAt ? "You've reached the limit for this. Try again later." : "You've reached the limit for this.",
      { retryAt: retryAt ? retryAt.toISOString() : "" },
    );
    this.name = "AiCapError";
    this.retryAt = retryAt;
  }
}

/** OPENROUTER_API_KEY is missing. Thrown before any reservation or network call. */
export class AiUnavailableError extends ApiError {
  constructor() {
    super(503, "ai_unavailable", AI_UNAVAILABLE_MESSAGE);
    this.name = "AiUnavailableError";
  }
}

/** The student text plus history is over the feature's input limit. Nothing was reserved or sent. */
export class AiInputTooLargeError extends ApiError {
  constructor() {
    super(413, "ai_input_too_large", "That's too long. Shorten it and try again.");
    this.name = "AiInputTooLargeError";
  }
}

/** The provider failed, timed out or returned output that didn't pass validation. */
export class AiFailedError extends ApiError {
  constructor() {
    super(502, "ai_failed", "The AI couldn't answer just now. Try again in a minute.");
    this.name = "AiFailedError";
  }
}
