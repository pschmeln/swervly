import "server-only";
import { generateText, isStepCount, NoObjectGeneratedError, Output, streamText, type Tool } from "ai";
import type { z } from "zod";
import { reportFailure } from "@/lib/sentry";
import {
  assertObjectInputFits,
  BUDGETS,
  FEATURE_JOB,
  fitHistory,
  OBJECT_TIMEOUT_MS,
  STREAM_TIMEOUT_MS,
  type AiFeature,
  type ChatMessage,
} from "./caps";
import { AiFailedError } from "./errors";
import { openRouterKeyOrNull, pauseInfix, type AiRoute } from "./key";
import type { ModelJob } from "./models";
import { isInfixLimitError, routeModel } from "./provider";
import { startCall } from "./start";
import { finishUsage, refundUsage, type UsageLease } from "./usage";

/**
 * The only way the app calls a model (AGENTS.md rule 5, contract 1a). Before anything is sent:
 * key check, input budget, cap reservation (see start.ts). Requests go to Infix first while
 * INFIXSPEED_API_KEY is set, else to OpenRouter with the job's [primary, fallback] list and zdr +
 * data_collection "deny" (provider.ts). When Infix refuses for its key, credit or rate limit, it is
 * paused (key.ts); aiObject then retries once on OpenRouter.
 *
 * After the call:
 *   - answered: the reserved ai_usage row records the model that answered and the tokens;
 *   - provider error or timeout before any answer: the row is deleted (refund);
 *   - answered but the output failed validation: the row is kept, because tokens were spent.
 *
 * Callers build prompts with student text wrapped as data (wrapAsData) and take user and school
 * ids from the session, never from model output.
 */

export type { AiFeature } from "./caps";
export { AiCapError, AiFailedError, AiInputTooLargeError, AiUnavailableError, AI_UNAVAILABLE_MESSAGE } from "./errors";

/** What aiStream resolves to: the SDK's StreamTextResult for a tool set. */
export type AiStreamResult = ReturnType<typeof streamText<Record<string, Tool>>>;

/** Retries at the SDK level, on top of OpenRouter's own fallback to the second model. */
const MAX_RETRIES = 1;
/** Stream parts that mean the model has started answering (tokens spent). "start" isn't one. */
const ANSWER_CHUNKS = new Set(["text-delta", "reasoning-delta", "tool-input-start", "tool-input-delta", "tool-call", "source", "file"]);

/** Model steps one aiStream call may take when it has tools (each step is a model call). */
const MAX_TOOL_STEPS = 5;

function jobFor(feature: AiFeature, model: ModelJob | undefined): ModelJob {
  return model ?? FEATURE_JOB[feature];
}

/** Reports a failed call by code and user id only: never the prompt, the output or the error text. */
function reportCallFailure(code: string, lease: UsageLease, error: unknown): void {
  const name = error instanceof Error ? error.name : typeof error;
  reportFailure(code, lease.userId, { error: new Error(`${code}:${name}`) });
}

function isTimeout(error: unknown): boolean {
  return error instanceof Error && (error.name === "TimeoutError" || error.name === "AbortError");
}

/**
 * After an Infix call failed: pauses Infix when the failure was its key, credit or rate limit, and
 * returns the OpenRouter route to retry on, or null (not an Infix call, a timeout, or no
 * OpenRouter key). A timeout isn't retried, so one call never waits twice the timeout.
 */
function afterInfixFailure(route: AiRoute, error: unknown, lease: UsageLease): AiRoute | null {
  if (route.provider !== "infix") return null;
  if (isInfixLimitError(error)) {
    pauseInfix();
    reportCallFailure("ai_infix_paused", lease, error);
  }
  if (isTimeout(error)) return null;
  const apiKey = openRouterKeyOrNull();
  if (!apiKey) return null;
  reportCallFailure("ai_infix_fallback", lease, error);
  return { provider: "openrouter", apiKey };
}

export async function aiObject<T>(o: {
  feature: AiFeature;
  userId: string;
  /**
   * The plan id, for per-project caps. Required for resume_bullets. It must be a plan id the
   * route already loaded with `where user_id = <session user id>` (from apiUser()), never an id
   * taken from the request or the model as is. The per-user backstop in CAPS limits the damage
   * if a route gets this wrong, but it is not a replacement for the ownership check.
   */
  scopeId?: string;
  schema: z.ZodType<T>;
  system: string;
  prompt: string;
  model?: ModelJob;
}): Promise<T> {
  const { route, lease } = await startCall({
    feature: o.feature,
    userId: o.userId,
    scopeId: o.scopeId,
    checkInput: () => assertObjectInputFits(o.feature, o.system, o.prompt),
  });
  const job = jobFor(o.feature, o.model);
  const send = (r: AiRoute) =>
    generateText({
      model: routeModel(r, job),
      system: o.system,
      prompt: o.prompt,
      output: Output.object({ schema: o.schema }),
      maxOutputTokens: BUDGETS[o.feature].maxOutputTokens,
      maxRetries: MAX_RETRIES,
      timeout: OBJECT_TIMEOUT_MS,
    });
  try {
    let result: Awaited<ReturnType<typeof send>>;
    try {
      result = await send(route);
    } catch (error) {
      // One retry on OpenRouter when Infix failed; the same cap slot covers both attempts.
      const retry = afterInfixFailure(route, error, lease);
      if (!retry) throw error;
      result = await send(retry);
    }
    await finishUsage(lease, {
      model: result.response.modelId,
      tokensIn: result.usage.inputTokens ?? null,
      tokensOut: result.usage.outputTokens ?? null,
    });
    return result.output as T;
  } catch (error) {
    if (NoObjectGeneratedError.isInstance(error) && error.response) {
      // The model answered, so the call counts.
      await finishUsage(lease, {
        model: error.response.modelId,
        tokensIn: error.usage?.inputTokens ?? null,
        tokensOut: error.usage?.outputTokens ?? null,
      });
      reportCallFailure("ai_invalid_output", lease, error);
    } else {
      await refundUsage(lease);
      reportCallFailure(isTimeout(error) ? "ai_timeout" : "ai_provider_error", lease, error);
    }
    throw new AiFailedError();
  }
}

/**
 * Streams a chat answer. aiStream starts consuming its own copy of the stream before returning
 * (the SDK tees it, so the route still gets every chunk), so the stream runs to the end and onEnd
 * records the model and tokens even if the route never reads the result or the client leaves.
 * Routes should still pass `abortSignal: req.signal`: a client that leaves then stops the request
 * (no more tokens spent) and the usage row is settled by onAbort, instead of running to the end.
 */
export async function aiStream(o: {
  feature: AiFeature;
  userId: string;
  /**
   * The plan id, for per-project caps. Required for resume_bullets. It must be a plan id the
   * route already loaded with `where user_id = <session user id>` (from apiUser()), never an id
   * taken from the request or the model as is. The per-user backstop in CAPS limits the damage
   * if a route gets this wrong, but it is not a replacement for the ownership check.
   */
  scopeId?: string;
  system: string;
  messages: ChatMessage[];
  tools?: Record<string, Tool>;
  model?: ModelJob;
  /** Pass the route's req.signal. Aborting it settles the usage row. */
  abortSignal?: AbortSignal;
}): Promise<AiStreamResult> {
  let messages: ChatMessage[] = [];
  const { route, lease } = await startCall({
    feature: o.feature,
    userId: o.userId,
    scopeId: o.scopeId,
    checkInput: () => {
      messages = fitHistory(o.feature, o.system, o.messages);
    },
  });

  let answered = false;
  let settled = false;
  let lastModel: string | null = null;
  const settle = async (outcome: { kind: "done"; model: string; tokensIn: number | null; tokensOut: number | null } | { kind: "failed"; error: unknown }) => {
    if (settled) return;
    settled = true;
    // A stream isn't retried (part of it may already be on screen), but a refused Infix call pauses
    // Infix so the next call goes to OpenRouter.
    if (outcome.kind === "failed" && route.provider === "infix" && isInfixLimitError(outcome.error)) {
      pauseInfix();
      reportCallFailure("ai_infix_paused", lease, outcome.error);
    }
    if (outcome.kind === "done") {
      await finishUsage(lease, { model: outcome.model, tokensIn: outcome.tokensIn, tokensOut: outcome.tokensOut });
    } else if (answered) {
      // Part of an answer was streamed, so tokens were spent: keep the row. If the stream broke
      // before the first step ended, the SDK never said which model answered: "unknown".
      await finishUsage(lease, { model: lastModel ?? "unknown", tokensIn: null, tokensOut: null });
      reportCallFailure("ai_stream_interrupted", lease, outcome.error);
    } else {
      await refundUsage(lease);
      // The route's signal aborts with an AbortError too: that's the client leaving, not a timeout.
      const code = o.abortSignal?.aborted ? "ai_client_abort" : isTimeout(outcome.error) ? "ai_timeout" : "ai_provider_error";
      reportCallFailure(code, lease, outcome.error);
    }
  };

  try {
    const result = startStream();
    // Safety net: errors reach settle() through onError/onAbort, so this copy ignores them.
    void result.consumeStream({ onError: () => {} });
    return result;
  } catch (error) {
    // streamText threw before starting (bad arguments): nothing was sent, so give the slot back.
    await settle({ kind: "failed", error });
    throw new AiFailedError();
  }

  function startStream(): AiStreamResult {
    return streamText({
      model: routeModel(route, jobFor(o.feature, o.model)),
      system: o.system,
      messages,
      tools: o.tools,
      stopWhen: isStepCount(o.tools ? MAX_TOOL_STEPS : 1),
      maxOutputTokens: BUDGETS[o.feature].maxOutputTokens,
      maxRetries: MAX_RETRIES,
      timeout: { totalMs: STREAM_TIMEOUT_MS },
      abortSignal: o.abortSignal,
      onChunk: ({ chunk }) => {
        if (ANSWER_CHUNKS.has(chunk.type)) answered = true;
      },
      onStepEnd: (step) => {
        lastModel = step.response.modelId;
      },
      onEnd: (event) =>
        settle({
          kind: "done",
          model: event.response.modelId,
          tokensIn: event.totalUsage.inputTokens ?? null,
          tokensOut: event.totalUsage.outputTokens ?? null,
        }),
      onError: ({ error }) => settle({ kind: "failed", error }),
      onAbort: ({ reason }) => settle({ kind: "failed", error: reason ?? new Error("AbortError") }),
    });
  }
}
