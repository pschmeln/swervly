import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { z } from "zod";
import { fakeState, resetFakeState } from "./fake-usage-db";

vi.mock("server-only", () => ({}));

/**
 * Infix first, OpenRouter after (Dec 15, 2026), against fake Infix and OpenRouter servers (global
 * fetch) and the fake ai_usage database. No test reaches the network.
 */

vi.mock("@/db", async () => {
  const fake = await import("./fake-usage-db");
  return fake.fakeDbModule(fake.fakeState);
});

const mocks = vi.hoisted(() => ({ reports: [] as unknown[][] }));
vi.mock("@/lib/sentry", () => ({
  reportFailure: (...args: unknown[]) => mocks.reports.push(args),
}));

import { aiObject, aiStream, AiFailedError } from "@/lib/ai/client";
import { aiAvailable, resetInfixPause } from "@/lib/ai/key";
import { MODELS } from "@/lib/ai/models";
import { INFIX_BASE_URL, INFIX_MODEL } from "@/lib/ai/provider";

const USER = "11111111-1111-4111-8111-111111111111";
const INFIX_KEY = "infix-test-key-not-real";
const OR_KEY = "openrouter-test-key-not-real";
const schema = z.object({ title: z.string() });

type Captured = { host: "infix" | "openrouter"; url: string; headers: Headers; body: Record<string, unknown> };
let requests: Captured[] = [];
let infixRespond: (body: Record<string, unknown>) => Response;
let openRouterRespond: (body: Record<string, unknown>) => Response;

function jsonResponse(model: string, content: string): Response {
  return Response.json({
    id: "gen-1",
    model,
    choices: [{ index: 0, message: { role: "assistant", content }, finish_reason: "stop" }],
    usage: { prompt_tokens: 100, completion_tokens: 20, total_tokens: 120 },
  });
}

function sseResponse(model: string, parts: string[]): Response {
  const chunks = [
    ...parts.map((text) => ({ id: "gen-2", model, choices: [{ index: 0, delta: { role: "assistant", content: text }, finish_reason: null }] })),
    { id: "gen-2", model, choices: [{ index: 0, delta: {}, finish_reason: "stop" }], usage: { prompt_tokens: 50, completion_tokens: 5, total_tokens: 55 } },
  ];
  const text = chunks.map((c) => `data: ${JSON.stringify(c)}\n\n`).join("") + "data: [DONE]\n\n";
  return new Response(text, { headers: { "Content-Type": "text/event-stream" } });
}

const ok = (body: Record<string, unknown>) => jsonResponse(String(body.model), JSON.stringify({ title: "ok" }));
const refused = (status: number) => () => Response.json({ error: { message: "refused", code: status } }, { status });

beforeEach(() => {
  resetFakeState();
  resetInfixPause();
  mocks.reports.length = 0;
  requests = [];
  infixRespond = ok;
  openRouterRespond = ok;
  vi.stubEnv("INFIXSPEED_API_KEY", INFIX_KEY);
  vi.stubEnv("OPENROUTER_API_KEY", OR_KEY);
  vi.stubGlobal(
    "fetch",
    vi.fn(async (input: RequestInfo | URL, init: RequestInit = {}) => {
      const url = typeof input === "string" ? input : input instanceof URL ? input.href : input.url;
      const host = url.startsWith(`${INFIX_BASE_URL}/`) ? "infix" : url.startsWith("https://openrouter.ai/") ? "openrouter" : null;
      if (!host) throw new Error(`unexpected network call: ${url}`);
      const body = JSON.parse(String(init.body)) as Record<string, unknown>;
      requests.push({ host, url, headers: new Headers(init.headers), body });
      return host === "infix" ? infixRespond(body) : openRouterRespond(body);
    }),
  );
});
afterEach(() => {
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
});

const objectCall = () => aiObject({ feature: "project_gen", userId: USER, schema, system: "You design projects.", prompt: "build" });
const streamCall = () => aiStream({ feature: "project_chat", userId: USER, system: "You coach.", messages: [{ role: "user", content: "hi" }] });

describe("infix-first", () => {
  it("aiObject goes to Infix's chat completions with infix-v1-preview and the Infix key only", async () => {
    await expect(objectCall()).resolves.toEqual({ title: "ok" });
    expect(requests).toHaveLength(1);
    const [r] = requests;
    expect(r.url).toBe(`${INFIX_BASE_URL}/chat/completions`);
    expect(r.body.model).toBe(INFIX_MODEL);
    expect(r.body.models).toBeUndefined();
    expect(r.body.provider).toBeUndefined();
    expect(r.headers.get("authorization")).toBe(`Bearer ${INFIX_KEY}`);
    expect(JSON.stringify(r.body)).not.toContain(OR_KEY);
    expect(fakeState.rows).toMatchObject([{ model: INFIX_MODEL, tokens_in: 100, tokens_out: 20 }]);
  });

  it("aiStream goes to Infix too", async () => {
    infixRespond = (body) => sseResponse(String(body.model), ["Hi", "!"]);
    const result = await streamCall();
    await expect(result.text).resolves.toBe("Hi!");
    expect(requests.map((r) => r.host)).toEqual(["infix"]);
    await vi.waitFor(() => expect(fakeState.rows[0]?.model).toBe(INFIX_MODEL));
  });

  it("aiAvailable is true with only the Infix key", () => {
    vi.stubEnv("OPENROUTER_API_KEY", "");
    expect(aiAvailable()).toBe(true);
  });

  it("without INFIXSPEED_API_KEY everything goes to OpenRouter as before", async () => {
    vi.stubEnv("INFIXSPEED_API_KEY", "");
    await objectCall();
    expect(requests.map((r) => r.host)).toEqual(["openrouter"]);
    expect(requests[0].body.provider).toEqual({ zdr: true, data_collection: "deny" });
  });
});

describe("infix-used-up-switches-to-openrouter", () => {
  it.each([401, 402, 403, 429])("Infix %i: aiObject retries on OpenRouter, and later calls skip Infix", { timeout: 15_000 }, async (status) => {
    infixRespond = refused(status);
    await expect(objectCall()).resolves.toEqual({ title: "ok" });
    expect(requests.at(-1)?.host).toBe("openrouter");
    expect(requests.at(-1)?.body.models).toEqual([MODELS.project.primary, MODELS.project.fallback]);
    expect(fakeState.rows).toHaveLength(1);
    expect(fakeState.rows[0].model).toBe(MODELS.project.primary);
    expect(mocks.reports.map((r) => r[0])).toContain("ai_infix_paused");

    requests = [];
    await objectCall();
    expect(requests.map((r) => r.host)).toEqual(["openrouter"]);
  });

  it("an Infix server error: retried on OpenRouter, Infix paused, and the report names the status only", { timeout: 15_000 }, async () => {
    infixRespond = () => new Response("upstream says: secret prompt text", { status: 500 });
    await expect(objectCall()).resolves.toEqual({ title: "ok" });
    expect(requests.at(-1)?.host).toBe("openrouter");
    const report = mocks.reports.find((r) => r[0] === "ai_infix_failed");
    expect(String(report?.[1])).toContain("status=500");
    expect(JSON.stringify(mocks.reports)).not.toContain("secret prompt text");

    infixRespond = ok;
    requests = [];
    await objectCall();
    expect(requests.map((r) => r.host)).toEqual(["openrouter"]);
  });

  it("Infix refuses and there is no OpenRouter key: AiFailedError, the slot is refunded", { timeout: 15_000 }, async () => {
    vi.stubEnv("OPENROUTER_API_KEY", "");
    infixRespond = refused(402);
    await expect(objectCall()).rejects.toBeInstanceOf(AiFailedError);
    expect(requests.every((r) => r.host === "infix")).toBe(true);
    expect(fakeState.rows).toHaveLength(0);
  });

  it("aiStream refused by Infix: that stream fails, the next call goes to OpenRouter", { timeout: 15_000 }, async () => {
    infixRespond = refused(402);
    const result = await streamCall();
    await result.consumeStream({ onError: () => {} });
    await vi.waitFor(() => expect(mocks.reports.map((r) => r[0])).toContain("ai_infix_paused"));
    openRouterRespond = (body) => sseResponse(String(body.model), ["ok"]);
    requests = [];
    await (await streamCall()).consumeStream();
    expect(requests.map((r) => r.host)).toEqual(["openrouter"]);
  });
});
