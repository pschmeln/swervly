import { beforeEach, describe, expect, it, vi } from "vitest";
import { fakeState as state, resetFakeState } from "./fake-usage-db";

// server-only throws outside the Next bundler; the AI and export modules import it.
vi.mock("server-only", () => ({}));

vi.mock("@/db", async () => {
  const fake = await import("./fake-usage-db");
  return fake.fakeDbModule(fake.fakeState);
});

import { CAPS, type AiFeature } from "@/lib/ai/caps";
import { AiCapError } from "@/lib/ai/errors";
import { refundUsage, reservationStatements, reserveUsage } from "@/lib/ai/usage";

const USER_A = "11111111-1111-4111-8111-111111111111";
const USER_B = "22222222-2222-4222-8222-222222222222";
const PLAN_X = "33333333-3333-4333-8333-333333333333";
const PLAN_Y = "44444444-4444-4444-8444-444444444444";

function seed(userId: string, feature: AiFeature, count: number, opts: { scopeId?: string; ageMs?: number } = {}) {
  for (let i = 0; i < count; i++) {
    state.rows.push({
      id: `seed-${state.rows.length}`,
      user_id: userId,
      feature,
      scope_id: opts.scopeId ?? null,
      model: "anthropic/claude-sonnet-5.5",
      tokens_in: 1,
      tokens_out: 1,
      created_at: state.now - (opts.ageMs ?? 1000) - i,
    });
  }
}

beforeEach(() => {
  resetFakeState();
});

describe("cap-blocks-at-limit", () => {
  const cases: [AiFeature, number, string | undefined][] = [
    ["project_gen", 5, undefined],
    ["project_replan", 3, undefined],
    ["project_chat", 30, undefined],
    ["resume_bullets", 3, PLAN_X],
    ["advisor_chat", 50, undefined],
  ];
  it.each(cases)("%s allows %i calls, then refuses", async (feature, limit, scopeId) => {
    expect(CAPS[feature].limit).toBe(limit);
    for (let i = 0; i < limit; i++) await reserveUsage(USER_A, feature, scopeId);
    await expect(reserveUsage(USER_A, feature, scopeId)).rejects.toBeInstanceOf(AiCapError);
    expect(state.rows).toHaveLength(limit);
  });
});

describe("cap-concurrent-at-limit", () => {
  it("lets exactly one of two simultaneous calls take the last slot", async () => {
    seed(USER_A, "project_gen", 4);
    const results = await Promise.allSettled([
      reserveUsage(USER_A, "project_gen", undefined),
      reserveUsage(USER_A, "project_gen", undefined),
    ]);
    expect(results.filter((r) => r.status === "fulfilled")).toHaveLength(1);
    const rejected = results.filter((r): r is PromiseRejectedResult => r.status === "rejected");
    expect(rejected).toHaveLength(1);
    expect(rejected[0].reason).toBeInstanceOf(AiCapError);
    expect(state.rows.filter((r) => r.user_id === USER_A && r.feature === "project_gen")).toHaveLength(5);
  });

  it("holds for ten simultaneous calls at the limit", async () => {
    seed(USER_A, "resume_bullets", 2, { scopeId: PLAN_X });
    const results = await Promise.allSettled(
      Array.from({ length: 10 }, () => reserveUsage(USER_A, "resume_bullets", PLAN_X)),
    );
    expect(results.filter((r) => r.status === "fulfilled")).toHaveLength(1);
    expect(state.rows.filter((r) => r.scope_id === PLAN_X)).toHaveLength(3);
  });

  it("takes the lock in the same batch as the conditional insert", async () => {
    await reserveUsage(USER_A, "project_chat", undefined);
    const [batch] = state.batches;
    expect(batch[0]).toContain("pg_advisory_xact_lock");
    expect(batch[1]).toMatch(/^insert into ai_usage .* where \(select count\(\*\) from ai_usage where .*\) < \$\d+ returning id$/);
  });
});

describe("cap-other-users-rows-ignored", () => {
  it("never counts another user's calls", async () => {
    seed(USER_B, "project_gen", 5);
    await expect(reserveUsage(USER_A, "project_gen", undefined)).resolves.toMatchObject({ userId: USER_A });
  });

  it("locks per user, so users never wait on each other", () => {
    const a = reservationStatements(USER_A, "project_gen", undefined);
    const b = reservationStatements(USER_B, "project_gen", undefined);
    expect(a.lock.queryChunks).not.toEqual(b.lock.queryChunks);
  });
});

describe("resume-bullets-by-scope", () => {
  it("counts per plan: 3 on plan X don't block plan Y", async () => {
    seed(USER_A, "resume_bullets", 3, { scopeId: PLAN_X });
    await expect(reserveUsage(USER_A, "resume_bullets", PLAN_X)).rejects.toBeInstanceOf(AiCapError);
    await expect(reserveUsage(USER_A, "resume_bullets", PLAN_Y)).resolves.toBeTruthy();
  });

  it("never resets with time", async () => {
    seed(USER_A, "resume_bullets", 3, { scopeId: PLAN_X, ageMs: 365 * 24 * 3600 * 1000 });
    await expect(reserveUsage(USER_A, "resume_bullets", PLAN_X)).rejects.toMatchObject({ retryAt: null });
  });

  it("throws without a scopeId, before any statement runs", async () => {
    await expect(reserveUsage(USER_A, "resume_bullets", undefined)).rejects.toThrow("ai_scope_required");
    expect(state.statements).toHaveLength(0);
  });
});

describe("resume-bullets-backstop", () => {
  const day = 24 * 3600 * 1000;
  const plan = (n: number) => `55555555-5555-4555-8555-${String(n).padStart(12, "0")}`;

  it("caps resume_bullets at 10 per user per 7 days across all plans", async () => {
    // 10 calls spread over 4 plans (3 + 3 + 3 + 1), all within the week.
    for (let n = 1; n <= 4; n++) seed(USER_A, "resume_bullets", n < 4 ? 3 : 1, { scopeId: plan(n), ageMs: n * day });
    expect(state.rows).toHaveLength(10);
    // A brand-new plan id has 0 of its 3, but the backstop is full.
    const error = await reserveUsage(USER_A, "resume_bullets", plan(99)).catch((e: unknown) => e);
    expect(error).toBeInstanceOf(AiCapError);
    // The oldest of the 10 was ~4 days ago, so a slot frees in ~3 days.
    const oldest = Math.min(...state.rows.map((r) => r.created_at));
    expect((error as AiCapError).retryAt?.toISOString()).toBe(new Date(oldest + 7 * day).toISOString());
  });

  it("doesn't count bullets older than 7 days toward the backstop", async () => {
    for (let n = 1; n <= 4; n++) seed(USER_A, "resume_bullets", 3, { scopeId: plan(n), ageMs: 8 * day });
    await expect(reserveUsage(USER_A, "resume_bullets", plan(99))).resolves.toBeTruthy();
  });

  it("still applies 3 per plan when the backstop has room, and says it never resets", async () => {
    seed(USER_A, "resume_bullets", 3, { scopeId: plan(1) });
    await expect(reserveUsage(USER_A, "resume_bullets", plan(1))).rejects.toMatchObject({ retryAt: null });
  });

  it("never counts another user's bullets", async () => {
    for (let n = 1; n <= 4; n++) seed(USER_B, "resume_bullets", 3, { scopeId: plan(n) });
    await expect(reserveUsage(USER_A, "resume_bullets", plan(99))).resolves.toBeTruthy();
  });

  it("holds under concurrency: two new plans at 9 of 10, only one gets the last slot", async () => {
    for (let n = 1; n <= 3; n++) seed(USER_A, "resume_bullets", 3, { scopeId: plan(n) });
    const results = await Promise.allSettled([
      reserveUsage(USER_A, "resume_bullets", plan(50)),
      reserveUsage(USER_A, "resume_bullets", plan(51)),
    ]);
    expect(results.filter((r) => r.status === "fulfilled")).toHaveLength(1);
    expect(state.rows.filter((r) => r.user_id === USER_A)).toHaveLength(10);
  });

  it("locks per user and feature, not per plan, so both limits are checked under one lock", () => {
    const x = reservationStatements(USER_A, "resume_bullets", PLAN_X);
    const y = reservationStatements(USER_A, "resume_bullets", PLAN_Y);
    expect(x.lock.queryChunks).toEqual(y.lock.queryChunks);
  });
});

describe("cap-retry-after", () => {
  it("says when the oldest counted call leaves the window", async () => {
    // Five calls in the last week; the oldest was 6 days ago, so a slot frees in 1 day.
    const day = 24 * 3600 * 1000;
    seed(USER_A, "project_gen", 4, { ageMs: day });
    state.rows.push({ id: "old", user_id: USER_A, feature: "project_gen", scope_id: null, model: "m", tokens_in: 1, tokens_out: 1, created_at: state.now - 6 * day });
    const error = await reserveUsage(USER_A, "project_gen", undefined).catch((e: unknown) => e);
    expect(error).toBeInstanceOf(AiCapError);
    expect((error as AiCapError).retryAt?.toISOString()).toBe(new Date(state.now + day).toISOString());
    expect((error as AiCapError).fields).toEqual({ retryAt: new Date(state.now + day).toISOString() });
    expect((error as AiCapError).status).toBe(429);
  });

  it("doesn't count calls older than the window", async () => {
    seed(USER_A, "project_chat", 30, { ageMs: 25 * 3600 * 1000 });
    await expect(reserveUsage(USER_A, "project_chat", undefined)).resolves.toBeTruthy();
  });
});

describe("provider-error-refunds", () => {
  it("refunding frees the slot again", async () => {
    seed(USER_A, "project_replan", 2);
    const lease = await reserveUsage(USER_A, "project_replan", undefined);
    await expect(reserveUsage(USER_A, "project_replan", undefined)).rejects.toBeInstanceOf(AiCapError);
    await refundUsage(lease);
    await expect(reserveUsage(USER_A, "project_replan", undefined)).resolves.toBeTruthy();
  });

  it("never deletes a row whose model is set (the call was answered)", async () => {
    const lease = await reserveUsage(USER_A, "project_chat", undefined);
    state.rows[0].model = "anthropic/claude-haiku-5.5";
    await refundUsage(lease);
    expect(state.rows).toHaveLength(1);
    expect(state.rows[0].model).toBe("anthropic/claude-haiku-5.5");
  });

  it("only refunds the caller's own unanswered row", async () => {
    const lease = await reserveUsage(USER_A, "project_chat", undefined);
    await refundUsage({ id: lease.id, userId: USER_B });
    expect(state.rows).toHaveLength(1);
  });
});
