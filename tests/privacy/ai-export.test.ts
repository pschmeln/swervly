import { beforeEach, describe, expect, it, vi } from "vitest";

// server-only throws outside the Next bundler; the AI and export modules import it.
vi.mock("server-only", () => ({}));

/**
 * Account export covers migration 0015's tables for every user, advisor or not, and each query
 * reads only the caller's own rows.
 */

const USER_A = "11111111-1111-4111-8111-111111111111";
const USER_B = "22222222-2222-4222-8222-222222222222";

const mocks = vi.hoisted(() => ({
  captured: [] as { sql: string; params: unknown[] }[],
  feedbackRows: [] as Record<string, unknown>[],
}));

vi.mock("@/db", async () => {
  const { drizzle } = await import("drizzle-orm/pg-proxy");
  const db = drizzle(async (sql, params) => {
    mocks.captured.push({ sql, params });
    return { rows: [] };
  });
  return { db: Object.assign(db, { batch: async (queries: readonly PromiseLike<unknown>[]) => Promise.all(queries) }) };
});

import { advisorChatExportQuery, coopFeedbackExportQuery } from "@/features/advisors/exports";
import { aiUsageExportQuery } from "@/lib/ai/usage";

beforeEach(() => {
  mocks.captured.length = 0;
});

function sqlOf(query: { toSQL: () => { sql: string; params: unknown[] } }) {
  return query.toSQL();
}

describe("export-only-own-rows", () => {
  it("ai_usage export filters by the caller's user_id", () => {
    const { sql, params } = sqlOf(aiUsageExportQuery(USER_A));
    expect(sql).toMatch(/where "ai_usage"\."user_id" = \$1/);
    expect(params).toEqual([USER_A]);
  });

  it("advisor chat export filters by the caller's advisor_user_id", () => {
    const { sql, params } = sqlOf(advisorChatExportQuery(USER_A));
    expect(sql).toMatch(/where "advisor_chat_messages"\."advisor_user_id" = \$1/);
    expect(params).toEqual([USER_A]);
  });

  it("coop_feedback export filters by the caller's author_user_id and doesn't repeat it", () => {
    const { sql, params } = sqlOf(coopFeedbackExportQuery(USER_A));
    expect(sql).toMatch(/where "coop_feedback"\."author_user_id" = \$1/);
    expect(params).toEqual([USER_A]);
    expect(sql.split(" from ")[0]).not.toContain("author_user_id");
  });

  it("user B's export never asks for user A's rows", () => {
    for (const query of [aiUsageExportQuery(USER_B), advisorChatExportQuery(USER_B), coopFeedbackExportQuery(USER_B)]) {
      expect(sqlOf(query).params).toEqual([USER_B]);
    }
  });
});
