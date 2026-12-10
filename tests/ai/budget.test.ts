import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { fakeState, resetFakeState } from "./fake-usage-db";

// server-only throws outside the Next bundler; the AI and export modules import it.
vi.mock("server-only", () => ({}));

vi.mock("@/db", async () => {
  const fake = await import("./fake-usage-db");
  return fake.fakeDbModule(fake.fakeState);
});

import {
  AI_FEATURES,
  assertObjectInputFits,
  BUDGETS,
  fitHistory,
  MAX_HISTORY_MESSAGES,
  MAX_MESSAGE_CHARS,
  MAX_SYSTEM_CHARS,
  type ChatMessage,
} from "@/lib/ai/caps";
import { AiInputTooLargeError, AiUnavailableError } from "@/lib/ai/errors";
import { startCall } from "@/lib/ai/start";

const USER = "11111111-1111-4111-8111-111111111111";
const fetchSpy = vi.fn(() => {
  throw new Error("network is off in tests");
});

beforeEach(() => {
  resetFakeState();
  vi.stubGlobal("fetch", fetchSpy);
  vi.stubEnv("OPENROUTER_API_KEY", "test-key-not-real");
});
afterEach(() => {
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
  fetchSpy.mockClear();
});

describe("budgets exist for every feature", () => {
  it.each(AI_FEATURES)("%s has an output-token and input-size limit", (feature) => {
    expect(BUDGETS[feature].maxOutputTokens).toBeGreaterThan(0);
    expect(BUDGETS[feature].maxInputChars).toBeGreaterThan(0);
  });
});

describe("oversized-input-refused-before-reservation", () => {
  it("refuses a one-shot prompt over the limit with no reservation and no network call", async () => {
    const prompt = "x".repeat(BUDGETS.project_gen.maxInputChars + 1);
    await expect(
      startCall({ feature: "project_gen", userId: USER, checkInput: () => assertObjectInputFits("project_gen", "sys", prompt) }),
    ).rejects.toBeInstanceOf(AiInputTooLargeError);
    expect(fakeState.statements).toHaveLength(0);
    expect(fetchSpy).not.toHaveBeenCalled();
  });

  it("refuses a chat whose newest message is too long on its own", async () => {
    const messages: ChatMessage[] = [{ role: "user", content: "x".repeat(MAX_MESSAGE_CHARS + 1) }];
    await expect(
      startCall({ feature: "project_chat", userId: USER, checkInput: () => fitHistory("project_chat", "sys", messages) }),
    ).rejects.toBeInstanceOf(AiInputTooLargeError);
    expect(fakeState.statements).toHaveLength(0);
    expect(fetchSpy).not.toHaveBeenCalled();
  });

  it("refuses an oversized system prompt (a bug guard)", () => {
    expect(() => assertObjectInputFits("project_gen", "s".repeat(MAX_SYSTEM_CHARS + 1), "hi")).toThrow(AiInputTooLargeError);
  });

  it("refuses an empty prompt", () => {
    expect(() => assertObjectInputFits("project_gen", "sys", "")).toThrow(AiInputTooLargeError);
  });

  it("checks the key before the input, so Preview shows 'unavailable', not 'too long'", async () => {
    vi.stubEnv("OPENROUTER_API_KEY", "");
    await expect(
      startCall({ feature: "project_gen", userId: USER, checkInput: () => assertObjectInputFits("project_gen", "sys", "") }),
    ).rejects.toBeInstanceOf(AiUnavailableError);
  });
});

describe("history-trimmed-to-fit", () => {
  const turn = (i: number, size: number): ChatMessage => ({ role: i % 2 === 0 ? "user" : "assistant", content: `${i}`.padEnd(size, "x") });

  it("keeps the newest messages that fit and drops the oldest", () => {
    const size = 1_000;
    const messages = Array.from({ length: 31 }, (_, i) => turn(i, size)); // ends on a user message (30)
    const kept = fitHistory("project_chat", "sys", messages);
    const total = kept.reduce((n, m) => n + m.content.length, 0);
    expect(total).toBeLessThanOrEqual(BUDGETS.project_chat.maxInputChars);
    expect(kept.at(-1)).toEqual(messages.at(-1));
    expect(kept[0].role).toBe("user");
    expect(kept.length).toBeLessThan(messages.length);
  });

  it("keeps at most MAX_HISTORY_MESSAGES", () => {
    const messages = Array.from({ length: 101 }, (_, i) => turn(i, 5));
    expect(fitHistory("advisor_chat", "sys", messages).length).toBeLessThanOrEqual(MAX_HISTORY_MESSAGES);
  });

  it("never starts the history on an assistant message", () => {
    const messages: ChatMessage[] = [
      { role: "user", content: "x".repeat(BUDGETS.project_chat.maxInputChars - 10) },
      { role: "assistant", content: "ok" },
      { role: "user", content: "next question" },
    ];
    expect(fitHistory("project_chat", "sys", messages)).toEqual([{ role: "user", content: "next question" }]);
  });

  it("refuses when the newest message isn't the student's", () => {
    expect(() => fitHistory("project_chat", "sys", [{ role: "user", content: "a" }, { role: "assistant", content: "b" }])).toThrow(
      AiInputTooLargeError,
    );
    expect(() => fitHistory("project_chat", "sys", [])).toThrow(AiInputTooLargeError);
  });
});
