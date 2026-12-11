import { getTableName, type Table } from "drizzle-orm";
import { beforeEach, describe, expect, it, vi } from "vitest";

/**
 * A missing table (42P01) leaves that export section empty. Any other database error fails the export.
 */

const USER_A = "11111111-1111-4111-8111-111111111111";

type Tagged = { __table?: string; __rows?: unknown[]; __ai?: boolean };

const mocks = vi.hoisted(() => ({
  seen: [] as string[],
  rows: {} as Record<string, unknown[]>,
  failure: null as { table: string; error: unknown } | null,
}));

vi.mock("server-only", () => ({}));

vi.mock("@/db", () => {
  function tagged(table: string): Tagged {
    const query: Tagged = { __table: table };
    const chain = () => query;
    for (const method of ["where", "orderBy", "limit", "innerJoin", "leftJoin"] as const) {
      (query as Record<string, unknown>)[method] = chain;
    }
    return query;
  }
  return {
    db: {
      select: () => ({
        from(table: Table) {
          return tagged(getTableName(table));
        },
      }),
      batch: async (queries: readonly Tagged[]) => {
        for (const query of queries) {
          if (query.__table) mocks.seen.push(query.__table);
          if (query.__table && mocks.failure?.table === query.__table) throw mocks.failure.error;
        }
        return queries.map((query) => {
          if (query.__rows) return query.__rows;
          if (query.__table === "users") return [{ id: USER_A }];
          if (query.__table && mocks.rows[query.__table]) return mocks.rows[query.__table];
          return [];
        });
      },
    },
  };
});

vi.mock("@/features/advisors/server", () => ({
  exportAdvisor: async () => ({ account: null, grants: [], views: [] }),
}));
vi.mock("@/features/community/server", () => ({
  exportCommunity: async () => ({ posts: [], comments: [] }),
  communityAccountDeletion: () => [],
}));
vi.mock("@/features/action/server", () => ({
  exportActionData: async () => ({ plans: [], tasks: [], skillProgress: [] }),
}));
vi.mock("@/features/profile/referrals", () => ({
  pointsLedgerExportQuery: () => ({ __rows: [] }),
  referralOnboardingAward: () => [],
}));
vi.mock("@/features/advisors/exports", () => ({
  coopFeedbackExportQuery: () => ({ __rows: [], __ai: true }),
  advisorChatExportQuery: () => ({ __rows: [], __ai: true }),
}));
vi.mock("@/lib/ai/usage", () => ({ aiUsageExportQuery: () => ({ __rows: [], __ai: true }) }));

import { exportAccount } from "@/features/profile/server";

const sectionKey = {
  feedback: "teamFeedback",
  major_submissions: "majorSubmissions",
  community_helpful: "helpfulMarks",
  community_reports: "reportsSubmitted",
  employers: "pendingEmployers",
  skills: "pendingSkills",
} as const;

function pgError(code: string): Error {
  return Object.assign(new Error("db error"), { code });
}

beforeEach(() => {
  mocks.seen.length = 0;
  mocks.rows = {};
  mocks.failure = null;
});

describe("export sections and missing tables", () => {
  it("reads each new section from its own table", async () => {
    mocks.rows.feedback = [{ id: "f1", page: "/settings", message: "hello", createdAt: "2026-01-01T00:00:00.000Z" }];
    const data = await exportAccount(USER_A);
    expect(data.user).toEqual({ id: USER_A });
    expect(data.teamFeedback).toEqual(mocks.rows.feedback);
    expect(data.majorSubmissions).toEqual([]);
    expect(data.helpfulMarks).toEqual([]);
    expect(data.reportsSubmitted).toEqual([]);
    expect(data.pendingEmployers).toEqual([]);
    expect(data.pendingSkills).toEqual([]);
    expect(mocks.seen).toEqual(expect.arrayContaining(Object.keys(sectionKey)));
  });

  it.each(Object.keys(sectionKey))("returns an empty %s section on 42P01 and still exports the account", async (table) => {
    mocks.failure = { table, error: pgError("42P01") };
    const data = await exportAccount(USER_A);
    expect(data.user).toEqual({ id: USER_A });
    expect(data[sectionKey[table as keyof typeof sectionKey]]).toEqual([]);
    expect(mocks.seen).toContain(table);
  });

  it("keeps the other sections when one table is missing, including a wrapped 42P01", async () => {
    mocks.rows.feedback = [{ id: "f1", page: "/x", message: "hi", createdAt: "2026-01-01T00:00:00.000Z" }];
    mocks.failure = { table: "skills", error: new Error("Failed query", { cause: pgError("42P01") }) };
    const data = await exportAccount(USER_A);
    expect(data.pendingSkills).toEqual([]);
    expect(data.teamFeedback).toEqual(mocks.rows.feedback);
  });

  it.each([
    ["a statement timeout (57014)", () => pgError("57014")],
    ["a missing column (42703)", () => pgError("42703")],
    ["a connection error with no code", () => new TypeError("fetch failed")],
  ])("fails the export on %s instead of hiding a section", async (_label, make) => {
    const error = make();
    mocks.failure = { table: "major_submissions", error };
    await expect(exportAccount(USER_A)).rejects.toBe(error);
  });
});
