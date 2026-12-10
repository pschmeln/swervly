import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { fakeState, resetFakeState } from "./fake-usage-db";

// server-only throws outside the Next bundler; the AI and export modules import it.
vi.mock("server-only", () => ({}));

vi.mock("@/db", async () => {
  const fake = await import("./fake-usage-db");
  return fake.fakeDbModule(fake.fakeState);
});

const fetchSpy = vi.fn(() => {
  throw new Error("network is off in tests");
});

beforeEach(() => {
  resetFakeState();
  vi.stubGlobal("fetch", fetchSpy);
});
afterEach(() => {
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
  fetchSpy.mockClear();
});

describe("missing-key-throws-unavailable", () => {
  it("importing the AI modules without a key doesn't throw", async () => {
    vi.stubEnv("OPENROUTER_API_KEY", "");
    vi.resetModules();
    await expect(import("@/lib/ai/start")).resolves.toBeTruthy();
    await expect(import("@/lib/ai/key")).resolves.toBeTruthy();
  }, 30_000); // fresh module graph after resetModules is slow under the full suite

  it.each([
    ["unset", undefined],
    ["empty", ""],
    ["blank", "   "],
  ])("throws AiUnavailableError when the key is %s, before any reservation or network call", async (_label, value) => {
    vi.stubEnv("OPENROUTER_API_KEY", value as string);
    if (value === undefined) delete process.env.OPENROUTER_API_KEY;
    const { startCall } = await import("@/lib/ai/start");
    const { AiUnavailableError, AI_UNAVAILABLE_MESSAGE } = await import("@/lib/ai/errors");
    const checkInput = vi.fn();
    const error = await startCall({ feature: "project_gen", userId: "11111111-1111-4111-8111-111111111111", checkInput }).catch(
      (e: unknown) => e,
    );
    expect(error).toBeInstanceOf(AiUnavailableError);
    expect((error as Error).message).toBe(AI_UNAVAILABLE_MESSAGE);
    expect((error as InstanceType<typeof AiUnavailableError>).status).toBe(503);
    expect(checkInput).not.toHaveBeenCalled();
    expect(fakeState.statements).toHaveLength(0);
    expect(fetchSpy).not.toHaveBeenCalled();
  });

  it("never falls back to another key", async () => {
    vi.stubEnv("OPENROUTER_API_KEY", "");
    vi.stubEnv("OPENAI_API_KEY", "other-key");
    vi.stubEnv("ANTHROPIC_API_KEY", "other-key");
    vi.stubEnv("AI_GATEWAY_API_KEY", "other-key");
    const { openRouterKey, aiAvailable } = await import("@/lib/ai/key");
    expect(() => openRouterKey()).toThrow();
    expect(aiAvailable()).toBe(false);
  });

  it("reads the key at call time", async () => {
    const { openRouterKey } = await import("@/lib/ai/key");
    vi.stubEnv("OPENROUTER_API_KEY", "test-key-not-real");
    expect(openRouterKey()).toBe("test-key-not-real");
  });
});
