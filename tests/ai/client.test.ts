import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { z } from "zod";
import { fakeState, resetFakeState } from "./fake-usage-db";

// server-only throws outside the Next bundler; the AI and export modules import it.
vi.mock("server-only", () => ({}));

/**
 * aiObject and aiStream against a fake OpenRouter (global fetch) and the fake ai_usage database.
 * No test reaches the network: any request this file doesn't answer fails the test.
 */

vi.mock("@/db", async () => {
  const fake = await import("./fake-usage-db");
  return fake.fakeDbModule(fake.fakeState);
});

const mocks = vi.hoisted(() => ({ reports: [] as unknown[][], objectTimeoutMs: 10_000, streamTimeoutMs: 10_000, streamTextThrows: false }));
vi.mock("ai", async (importOriginal) => {
  const actual = await importOriginal<typeof import("ai")>();
  return {
    ...actual,
    streamText: ((...args: Parameters<typeof actual.streamText>) => {
      if (mocks.streamTextThrows) throw new TypeError("invalid arguments");
      return actual.streamText(...args);
    }) as typeof actual.streamText,
  };
});
vi.mock("@/lib/sentry", () => ({
  reportFailure: (...args: unknown[]) => mocks.reports.push(args),
}));
// Timeouts are short only in the timeout tests; elsewhere the SDK's ~2 s retry backoff must fit.
vi.mock("@/lib/ai/caps", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/lib/ai/caps")>();
  return {
    ...actual,
    get OBJECT_TIMEOUT_MS() {
      return mocks.objectTimeoutMs;
    },
    get STREAM_TIMEOUT_MS() {
      return mocks.streamTimeoutMs;
    },
  };
});

import { aiObject, aiStream, AiCapError, AiFailedError, AiInputTooLargeError, AiUnavailableError } from "@/lib/ai/client";
import { BUDGETS } from "@/lib/ai/caps";
import { MODELS } from "@/lib/ai/models";

const USER = "11111111-1111-4111-8111-111111111111";
const PLAN = "33333333-3333-4333-8333-333333333333";
const KEY = "test-key-not-real";
const STUDENT_TEXT = "STUDENT_TEXT_MUST_NOT_LEAK";
const schema = z.object({ title: z.string() });

type Captured = { url: string; headers: Headers; body: Record<string, unknown> };
let requests: Captured[] = [];
let respond: (body: Record<string, unknown>, init: RequestInit) => Promise<Response> | Response;

function jsonResponse(model: string, content: string): Response {
  return Response.json({
    id: "gen-1",
    model,
    choices: [{ index: 0, message: { role: "assistant", content }, finish_reason: "stop" }],
    usage: { prompt_tokens: 120, completion_tokens: 30, total_tokens: 150 },
  });
}

function sseResponse(model: string, parts: string[]): Response {
  const chunks = [
    ...parts.map((text) => ({ id: "gen-2", model, choices: [{ index: 0, delta: { role: "assistant", content: text }, finish_reason: null }] })),
    { id: "gen-2", model, choices: [{ index: 0, delta: {}, finish_reason: "stop" }], usage: { prompt_tokens: 80, completion_tokens: 12, total_tokens: 92 } },
  ];
  const text = chunks.map((c) => `data: ${JSON.stringify(c)}\n\n`).join("") + "data: [DONE]\n\n";
  return new Response(text, { headers: { "Content-Type": "text/event-stream" } });
}

/** A request that never answers; it rejects only when the SDK aborts it (timeout). */
function hang(init: RequestInit): Promise<Response> {
  return new Promise((_resolve, reject) => {
    const signal = init.signal;
    const abort = () => reject(signal?.reason ?? new DOMException("aborted", "AbortError"));
    if (signal?.aborted) abort();
    signal?.addEventListener("abort", abort);
  });
}

beforeEach(() => {
  resetFakeState();
  mocks.reports.length = 0;
  mocks.objectTimeoutMs = 10_000;
  mocks.streamTimeoutMs = 10_000;
  mocks.streamTextThrows = false;
  requests = [];
  respond = (body) => jsonResponse(String(body.model), JSON.stringify({ title: "ok" }));
  vi.stubEnv("OPENROUTER_API_KEY", KEY);
  vi.stubGlobal(
    "fetch",
    vi.fn(async (input: RequestInfo | URL, init: RequestInit = {}) => {
      const url = typeof input === "string" ? input : input instanceof URL ? input.href : input.url;
      if (!url.startsWith("https://openrouter.ai/")) throw new Error(`unexpected network call: ${url}`);
      const body = JSON.parse(String(init.body)) as Record<string, unknown>;
      requests.push({ url, headers: new Headers(init.headers), body });
      return respond(body, init);
    }),
  );
});
afterEach(() => {
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
});

const objectCall = (overrides: Partial<Parameters<typeof aiObject>[0]> = {}) =>
  aiObject({ feature: "project_gen", userId: USER, schema, system: "You design projects.", prompt: STUDENT_TEXT, ...overrides });

const streamCall = (overrides: Partial<Parameters<typeof aiStream>[0]> = {}) =>
  aiStream({ feature: "project_chat", userId: USER, system: "You coach.", messages: [{ role: "user", content: STUDENT_TEXT }], ...overrides });

function expectPrivateRouting(body: Record<string, unknown>, job: keyof typeof MODELS) {
  expect(body.provider).toEqual({ zdr: true, data_collection: "deny" });
  expect(body.models).toEqual([MODELS[job].primary, MODELS[job].fallback]);
  expect(body.model).toBe(MODELS[job].primary);
}

describe("zdr-and-models-on-every-request", () => {
  it("aiObject sends zdr, data_collection deny and [primary, fallback] for its job", async () => {
    await expect(objectCall()).resolves.toEqual({ title: "ok" });
    expect(requests).toHaveLength(1);
    expectPrivateRouting(requests[0].body, "project");
    expect(requests[0].body.max_tokens).toBe(BUDGETS.project_gen.maxOutputTokens);
  });

  it("aiStream sends the same, for the chat job", async () => {
    respond = (body) => sseResponse(String(body.model), ["Hi", " there"]);
    const result = await streamCall();
    await expect(result.text).resolves.toBe("Hi there");
    expect(requests).toHaveLength(1);
    expectPrivateRouting(requests[0].body, "chat");
    expect(requests[0].body.stream).toBe(true);
    expect(requests[0].body.max_tokens).toBe(BUDGETS.project_chat.maxOutputTokens);
  });

  it("every job: project, chat and advisor, on both paths", async () => {
    await objectCall({ feature: "project_replan" });
    await objectCall({ feature: "resume_bullets", scopeId: PLAN });
    await objectCall({ feature: "project_gen", model: "advisor" });
    respond = (body) => sseResponse(String(body.model), ["ok"]);
    await (await streamCall({ feature: "advisor_chat" })).consumeStream();
    await (await streamCall({ feature: "project_chat", model: "project" })).consumeStream();
    const jobs: (keyof typeof MODELS)[] = ["project", "project", "advisor", "advisor", "project"];
    expect(requests).toHaveLength(jobs.length);
    requests.forEach((r, i) => expectPrivateRouting(r.body, jobs[i]));
  });

  it("retries keep the routing: a 500 then a success both carry it", { timeout: 15_000 }, async () => {
    let calls = 0;
    respond = (body) =>
      ++calls === 1 ? new Response("upstream", { status: 500 }) : jsonResponse(String(body.model), JSON.stringify({ title: "ok" }));
    await expect(objectCall()).resolves.toEqual({ title: "ok" });
    expect(requests).toHaveLength(2);
    requests.forEach((r) => expectPrivateRouting(r.body, "project"));
  });
});

describe("usage-records-answering-model", () => {
  it("stores the model OpenRouter says answered, with tokens", async () => {
    await objectCall();
    expect(fakeState.rows).toMatchObject([{ user_id: USER, feature: "project_gen", model: MODELS.project.primary, tokens_in: 120, tokens_out: 30 }]);
  });

  it("stores the fallback when the fallback answered", async () => {
    respond = () => jsonResponse(MODELS.project.fallback, JSON.stringify({ title: "ok" }));
    await objectCall();
    expect(fakeState.rows[0].model).toBe(MODELS.project.fallback);
    expect(requests[0].body.models).toEqual([MODELS.project.primary, MODELS.project.fallback]);
  });

  it("stores the streamed answer's model and total tokens once the stream ends", async () => {
    respond = () => sseResponse(MODELS.chat.fallback, ["a", "b"]);
    await (await streamCall()).consumeStream();
    await vi.waitFor(() => expect(fakeState.rows[0]?.model).toBe(MODELS.chat.fallback));
    expect(fakeState.rows[0]).toMatchObject({ tokens_in: 80, tokens_out: 12, feature: "project_chat" });
  });

  it("stores scope_id for per-project features", async () => {
    await objectCall({ feature: "resume_bullets", scopeId: PLAN });
    expect(fakeState.rows[0].scope_id).toBe(PLAN);
  });
});

describe("key-only-from-env", () => {
  it("sends the key from OPENROUTER_API_KEY as the bearer token and nowhere else", async () => {
    await objectCall();
    expect(requests[0].headers.get("authorization")).toBe(`Bearer ${KEY}`);
    expect(JSON.stringify(requests[0].body)).not.toContain(KEY);
  });
});

describe("missing-key-throws-unavailable (client)", () => {
  it.each(["aiObject", "aiStream"])("%s throws AiUnavailableError with no reservation and no request", async (path) => {
    vi.stubEnv("OPENROUTER_API_KEY", "");
    const call = path === "aiObject" ? objectCall() : streamCall();
    await expect(call).rejects.toBeInstanceOf(AiUnavailableError);
    expect(requests).toHaveLength(0);
    expect(fakeState.statements).toHaveLength(0);
  });
});

describe("refused before any request", () => {
  it("oversized input: AiInputTooLargeError, nothing reserved or sent", async () => {
    await expect(objectCall({ prompt: "x".repeat(BUDGETS.project_gen.maxInputChars + 1) })).rejects.toBeInstanceOf(AiInputTooLargeError);
    expect(fakeState.statements).toHaveLength(0);
    expect(requests).toHaveLength(0);
  });

  it("at the cap: AiCapError, no request", async () => {
    for (let i = 0; i < 5; i++) await objectCall();
    requests = [];
    await expect(objectCall()).rejects.toBeInstanceOf(AiCapError);
    expect(requests).toHaveLength(0);
  });

  it("resume_bullets without scopeId: throws, no request", async () => {
    await expect(objectCall({ feature: "resume_bullets" })).rejects.toThrow("ai_scope_required");
    expect(requests).toHaveLength(0);
    expect(fakeState.statements).toHaveLength(0);
  });

  it("aiStream sends only the trimmed history", async () => {
    respond = (body) => sseResponse(String(body.model), ["ok"]);
    const long = "y".repeat(3_900);
    const messages = Array.from({ length: 9 }, (_, i) => ({ role: i % 2 === 0 ? ("user" as const) : ("assistant" as const), content: long }));
    await (await streamCall({ messages })).consumeStream();
    const sent = (requests[0].body.messages as { role: string; content: unknown }[]).filter((m) => m.role !== "system");
    expect(sent.length).toBeLessThan(messages.length);
    expect(sent[0].role).toBe("user");
  });
});

describe("timeouts-refund", () => {
  it("aiObject: a timeout is a provider error, so the slot is refunded", async () => {
    mocks.objectTimeoutMs = 100;
    respond = (_body, init) => hang(init);
    await expect(objectCall()).rejects.toBeInstanceOf(AiFailedError);
    expect(fakeState.rows).toHaveLength(0);
    expect(mocks.reports.map((r) => r[0])).toContain("ai_timeout");
  });

  it("aiStream: a timeout before any answer refunds the slot", async () => {
    mocks.streamTimeoutMs = 150;
    respond = (_body, init) => hang(init);
    const result = await streamCall();
    await result.consumeStream({ onError: () => {} });
    await vi.waitFor(() => expect(fakeState.rows).toHaveLength(0));
    expect(fakeState.statements.some((s) => s.sql.startsWith('delete from "ai_usage"'))).toBe(true);
    expect(mocks.reports.map((r) => r[0])).toEqual(["ai_timeout"]);
  });
});

describe("stream-start-failure-refunds", () => {
  it("refunds the slot when streamText throws before starting", async () => {
    mocks.streamTextThrows = true;
    await expect(streamCall()).rejects.toBeInstanceOf(AiFailedError);
    expect(fakeState.rows).toHaveLength(0);
    expect(requests).toHaveLength(0);
  });
});

describe("stream-interrupted-keeps-usage", () => {
  // The step never ends, so the SDK never reports which model answered: the row says "unknown".
  it("a stream that fails after part of an answer keeps the slot", async () => {
    respond = (body) => {
      const encoder = new TextEncoder();
      const first = { id: "gen-3", model: String(body.model), choices: [{ index: 0, delta: { role: "assistant", content: "Partial" }, finish_reason: null }] };
      const stream = new ReadableStream<Uint8Array>({
        start(controller) {
          controller.enqueue(encoder.encode(`data: ${JSON.stringify(first)}\n\n`));
          setTimeout(() => controller.error(new TypeError("connection reset")), 20);
        },
      });
      return new Response(stream, { headers: { "Content-Type": "text/event-stream" } });
    };
    await (await streamCall()).consumeStream({ onError: () => {} });
    await vi.waitFor(() => expect(fakeState.rows[0]?.model).toBe("unknown"));
    expect(fakeState.rows).toHaveLength(1);
    expect(mocks.reports.map((r) => r[0])).toContain("ai_stream_interrupted");
  });
});

describe("stream-aborted-settles-usage", () => {
  /** Sends one content chunk, then holds the connection open until the request is aborted. */
  function firstChunkThenHold(body: Record<string, unknown>, init: RequestInit): Response {
    const encoder = new TextEncoder();
    const first = { id: "gen-4", model: String(body.model), choices: [{ index: 0, delta: { role: "assistant", content: "Partial" }, finish_reason: null }] };
    const stream = new ReadableStream<Uint8Array>({
      start(controller) {
        controller.enqueue(encoder.encode(`data: ${JSON.stringify(first)}\n\n`));
        init.signal?.addEventListener("abort", () => controller.error(init.signal?.reason ?? new DOMException("aborted", "AbortError")));
      },
    });
    return new Response(stream, { headers: { "Content-Type": "text/event-stream" } });
  }

  it("client leaves after the first chunk (reader cancelled, req.signal aborted): row keeps a model, never null", async () => {
    respond = firstChunkThenHold;
    const request = new AbortController(); // stands in for req.signal
    const result = await streamCall({ abortSignal: request.signal });
    const reader = result.textStream.getReader();
    expect((await reader.read()).value).toBe("Partial");
    await reader.cancel();
    request.abort();
    await vi.waitFor(() => expect(fakeState.rows[0]?.model).not.toBeNull());
    expect(fakeState.rows).toHaveLength(1);
    expect(fakeState.rows[0].model).toBe("unknown");
    expect(mocks.reports.map((r) => r[0])).toContain("ai_stream_interrupted");
  });

  it("same, with the route's consumeStream() running unawaited, as the doc asks", async () => {
    respond = firstChunkThenHold;
    const request = new AbortController();
    const result = await streamCall({ abortSignal: request.signal });
    void result.consumeStream({ onError: () => {} });
    const reader = result.textStream.getReader();
    await reader.read();
    await reader.cancel();
    request.abort();
    await vi.waitFor(() => expect(fakeState.rows[0]?.model).toBe("unknown"));
  });

  it("client leaves before any answer: the slot is refunded", async () => {
    respond = (_body, init) => hang(init);
    const request = new AbortController();
    const result = await streamCall({ abortSignal: request.signal });
    void result.consumeStream({ onError: () => {} });
    await vi.waitFor(() => expect(requests).toHaveLength(1));
    request.abort();
    await vi.waitFor(() => expect(fakeState.rows).toHaveLength(0));
    expect(fakeState.statements.some((st) => st.sql.startsWith('delete from "ai_usage"'))).toBe(true);
    // The client left: not a timeout.
    expect(mocks.reports.map((r) => r[0])).toEqual(["ai_client_abort"]);
  });

  it("signal already aborted at the call: refunded and reported as a client abort, not a timeout", async () => {
    respond = (_body, init) => hang(init);
    const request = new AbortController();
    request.abort();
    const result = await streamCall({ abortSignal: request.signal });
    void result.consumeStream({ onError: () => {} });
    await vi.waitFor(() => expect(mocks.reports).toHaveLength(1));
    expect(fakeState.rows).toHaveLength(0);
    expect(mocks.reports.map((r) => r[0])).toEqual(["ai_client_abort"]);
  });

  it("a route that never reads the result: the row still ends with the model and tokens", async () => {
    respond = (body) => sseResponse(String(body.model), ["Never ", "read"]);
    await streamCall();
    await vi.waitFor(() => expect(fakeState.rows[0]?.model).toBe(MODELS.chat.primary));
    expect(fakeState.rows[0]).toMatchObject({ tokens_in: 80, tokens_out: 12 });
  });

  it("reader cancelled after one chunk with no abortSignal: the row is not left at model null", async () => {
    // The provider keeps answering after the client leaves; nothing aborts the request.
    respond = (body) => {
      const encoder = new TextEncoder();
      const chunk = (c: unknown) => encoder.encode(`data: ${JSON.stringify(c)}\n\n`);
      const model = String(body.model);
      const stream = new ReadableStream<Uint8Array>({
        start(controller) {
          controller.enqueue(chunk({ id: "gen-5", model, choices: [{ index: 0, delta: { role: "assistant", content: "Partial" }, finish_reason: null }] }));
          setTimeout(() => {
            controller.enqueue(chunk({ id: "gen-5", model, choices: [{ index: 0, delta: { content: " rest" }, finish_reason: null }] }));
            controller.enqueue(chunk({ id: "gen-5", model, choices: [{ index: 0, delta: {}, finish_reason: "stop" }], usage: { prompt_tokens: 80, completion_tokens: 12, total_tokens: 92 } }));
            controller.enqueue(encoder.encode("data: [DONE]\n\n"));
            controller.close();
          }, 50);
        },
      });
      return new Response(stream, { headers: { "Content-Type": "text/event-stream" } });
    };
    const result = await streamCall();
    const reader = result.textStream.getReader();
    expect((await reader.read()).value).toBe("Partial");
    await reader.cancel();
    await vi.waitFor(() => expect(fakeState.rows[0]?.model).toBe(MODELS.chat.primary));
    expect(fakeState.rows).toHaveLength(1);
    expect(fakeState.rows[0]).toMatchObject({ tokens_in: 80, tokens_out: 12 });
  });

  it("the route still gets the whole answer while aiStream consumes its own copy", async () => {
    respond = (body) => sseResponse(String(body.model), ["Hello ", "there"]);
    const result = await streamCall();
    let text = "";
    for await (const part of result.textStream) text += part;
    expect(text).toBe("Hello there");
    await vi.waitFor(() => expect(fakeState.rows[0]?.model).toBe(MODELS.chat.primary));
  });

  it("passes the signal through to the request", async () => {
    respond = (body) => sseResponse(String(body.model), ["ok"]);
    const request = new AbortController();
    const fetchSpy = vi.mocked(globalThis.fetch);
    await (await streamCall({ abortSignal: request.signal })).consumeStream();
    const signal = fetchSpy.mock.calls[0][1]?.signal as AbortSignal;
    request.abort();
    expect(signal.aborted).toBe(true);
  });
});

describe("bad-ids-refused-before-reservation", () => {
  it.each([
    ["userId", { userId: "not-a-uuid" }],
    ["scopeId", { feature: "resume_bullets" as const, scopeId: "x" }],
  ])("aiObject with a bad %s throws with zero requests and zero rows", async (_label, overrides) => {
    await expect(objectCall(overrides)).rejects.toThrow();
    expect(requests).toHaveLength(0);
    expect(fakeState.rows).toHaveLength(0);
    expect(fakeState.statements).toHaveLength(0);
  });

  it("aiStream with a bad userId throws with zero requests and zero rows", async () => {
    await expect(streamCall({ userId: "not-a-uuid" })).rejects.toThrow();
    expect(requests).toHaveLength(0);
    expect(fakeState.statements).toHaveLength(0);
  });
});

describe("provider-error-refunds / invalid-output-keeps-usage", () => {
  it("provider errors (after the SDK's retry) refund the slot", { timeout: 15_000 }, async () => {
    respond = () => new Response("upstream down", { status: 503 });
    await expect(objectCall()).rejects.toBeInstanceOf(AiFailedError);
    expect(fakeState.rows).toHaveLength(0);
    expect(mocks.reports.map((r) => r[0])).toContain("ai_provider_error");
  });

  it("output that fails the schema keeps the slot, with the model that answered", async () => {
    respond = (body) => jsonResponse(String(body.model), JSON.stringify({ wrong: true }));
    await expect(objectCall()).rejects.toBeInstanceOf(AiFailedError);
    expect(fakeState.rows).toHaveLength(1);
    expect(fakeState.rows[0].model).toBe(MODELS.project.primary);
    expect(mocks.reports.map((r) => r[0])).toContain("ai_invalid_output");
  });
});

describe("no-text-in-telemetry", () => {
  it("failure reports carry only a code and the user id: no student text, output or key", { timeout: 15_000 }, async () => {
    respond = (body) => jsonResponse(String(body.model), JSON.stringify({ wrong: `${STUDENT_TEXT} echoed` }));
    await objectCall().catch(() => {});
    respond = () => new Response(`error mentioning ${STUDENT_TEXT}`, { status: 400 });
    await objectCall().catch(() => {});
    mocks.objectTimeoutMs = 100;
    respond = (_body, init) => hang(init);
    await objectCall().catch(() => {});
    expect(mocks.reports.length).toBeGreaterThanOrEqual(3);
    for (const [code, detail, context] of mocks.reports) {
      expect(typeof code).toBe("string");
      // The user id, then only error names, HTTP status and finish reason: never message text.
      expect(String(detail)).toMatch(
        new RegExp(`^${USER}( [A-Za-z_]+( status=\\d+)?( finish=[a-z-]+)?( cause\\(.*\\))?)?$`),
      );
      expect(String(detail).replace(/cause\(|\)/g, " ")).toMatch(/^[\w\s=-]+$/);
      const error = (context as { error: Error }).error;
      const text = `${error.message} ${error.stack ?? ""} ${JSON.stringify(context)}`;
      expect(text).not.toContain(STUDENT_TEXT);
      expect(text).not.toContain(KEY);
    }
  });

  it("the thrown error the route sees has no student text either", async () => {
    respond = () => new Response(`bad ${STUDENT_TEXT}`, { status: 400 });
    const error = (await objectCall().catch((e: unknown) => e)) as Error;
    expect(error).toBeInstanceOf(AiFailedError);
    expect(error.message).not.toContain(STUDENT_TEXT);
  });
});
