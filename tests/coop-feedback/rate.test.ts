import { beforeEach, describe, expect, it, vi } from "vitest";

const captured: { sql: string; params: unknown[] }[] = [];
let rows: unknown[] = [];
vi.mock("@/db", async () => {
  const { drizzle } = await import("drizzle-orm/pg-proxy");
  return {
    db: drizzle(async (sql, params) => {
      captured.push({ sql, params });
      return { rows };
    }),
  };
});

import { DAILY_FEEDBACK_LIMIT, RATE_ACTION, takeFeedbackSlot } from "@/features/coop-feedback/rate";

const USER = "11111111-1111-4111-8111-111111111111";

beforeEach(() => {
  captured.length = 0;
  rows = [{ count: 1 }];
});

describe("the daily feedback limit", () => {
  it("is one conditional upsert on the student's own bucket for today (UTC), capped at 5", async () => {
    await takeFeedbackSlot(USER, new Date("2026-12-09T23:59:00.000Z"));
    const [{ sql, params }] = captured;
    expect(DAILY_FEEDBACK_LIMIT).toBe(5);
    expect(sql).toContain("insert into community_rate_buckets");
    expect(sql).toContain("where community_rate_buckets.count <");
    expect(params).toEqual([USER, RATE_ACTION, "2026-12-09T00:00:00.000Z", DAILY_FEEDBACK_LIMIT]);
  });

  it("throws 429 when the bucket is full (the upsert returns no row)", async () => {
    rows = [];
    await expect(takeFeedbackSlot(USER)).rejects.toMatchObject({ status: 429, code: "rate_limited" });
  });

  it("the window doesn't depend on deletes: there is no code path that lowers the count", async () => {
    const { readFileSync } = await import("node:fs");
    const source = ["src/features/coop-feedback/rate.ts", "src/features/coop-feedback/server.ts"].map((file) => readFileSync(file, "utf8")).join("\n");
    expect(source).not.toMatch(/count\s*-\s*1|delete from community_rate_buckets/i);
  });
});
