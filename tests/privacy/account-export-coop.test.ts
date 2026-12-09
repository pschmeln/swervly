import { beforeEach, describe, expect, it, vi } from "vitest";

/**
 * coop-feedback-in-every-export: a student's own anonymous co-op feedback is in exportAccount
 * for every user, not only for advisors.
 */

const USER_A = "11111111-1111-4111-8111-111111111111";
const FEEDBACK = { id: "f1", category: "workload", body: "text", showName: false, status: "visible" };

const mocks = vi.hoisted(() => ({ firstBatch: true, aiBatchError: null as unknown }));

vi.mock("@/db", () => {
  const chain = (): Record<string, unknown> => {
    const c: Record<string, unknown> = { __rows: [] };
    for (const m of ["from", "where", "orderBy", "limit", "innerJoin", "leftJoin"]) c[m] = () => c;
    return c;
  };
  return {
    db: {
      select: () => chain(),
      batch: async (queries: { __rows?: unknown[]; __ai?: boolean }[]) => {
        if (mocks.aiBatchError && queries.some((q) => q.__ai)) throw mocks.aiBatchError;
        const out = queries.map((q) => q.__rows ?? []);
        if (mocks.firstBatch) {
          mocks.firstBatch = false;
          out[0] = [{ id: "11111111-1111-4111-8111-111111111111" }]; // the user row
        }
        return out;
      },
    },
  };
});
vi.mock("@/features/advisors/server", () => ({ exportAdvisor: async () => ({ account: null, grants: [], views: [] }) }));
vi.mock("@/features/community/server", () => ({ exportCommunity: async () => ({}), communityAccountDeletion: () => [] }));
vi.mock("@/features/action/server", () => ({ exportActionData: async () => ({ plans: [], tasks: [], skillProgress: [] }) }));
vi.mock("@/features/profile/referrals", () => ({ pointsLedgerExportQuery: () => ({ __rows: [] }), referralOnboardingAward: () => [] }));
vi.mock("@/features/advisors/exports", () => ({
  coopFeedbackExportQuery: (userId: string) => ({
    __rows: userId === "11111111-1111-4111-8111-111111111111" ? [{ id: "f1", category: "workload", body: "text", showName: false, status: "visible" }] : [],
  }),
  advisorChatExportQuery: () => ({ __rows: [], __ai: true }),
}));
vi.mock("@/lib/ai/usage", () => ({ aiUsageExportQuery: () => ({ __rows: [], __ai: true }) }));

import { exportAccount } from "@/features/profile/server";

beforeEach(() => {
  mocks.firstBatch = true;
  mocks.aiBatchError = null;
});

/** The shape Neon errors reach us in: db.batch throws it directly, or wrapped as `.cause`. */
function pgError(code: string): Error {
  return Object.assign(new Error("db error"), { code });
}

describe("coop-feedback-in-every-export", () => {
  it("includes coop_feedback for a student with no advisor account", async () => {
    const data = await exportAccount(USER_A);
    expect(data.advisor.account).toBeNull();
    expect(data.aiAndFeedback.coopFeedback).toEqual([FEEDBACK]);
    expect(data.aiAndFeedback.aiUsage).toEqual([]);
    expect(data.aiAndFeedback.advisorChatMessages).toEqual([]);
  });
});

describe("export-0015-missing-tables-only", () => {
  it("returns empty lists when the 0015 tables don't exist yet (42P01)", async () => {
    mocks.aiBatchError = pgError("42P01");
    const data = await exportAccount(USER_A);
    expect(data.aiAndFeedback).toEqual({ aiUsage: [], advisorChatMessages: [], coopFeedback: [] });
    expect(data.user).toEqual({ id: USER_A });
  });

  it("also recognizes 42P01 wrapped as the cause (single neon-http query shape)", async () => {
    mocks.aiBatchError = new Error("Failed query", { cause: pgError("42P01") });
    await expect(exportAccount(USER_A)).resolves.toMatchObject({ aiAndFeedback: { coopFeedback: [] } });
  });

  it.each([
    ["a statement timeout (57014)", () => pgError("57014")],
    ["a missing column (42703)", () => pgError("42703")],
    ["a connection error with no code", () => new TypeError("fetch failed")],
  ])("fails the export on %s instead of hiding it", async (_label, make) => {
    const error = make();
    mocks.aiBatchError = error;
    await expect(exportAccount(USER_A)).rejects.toBe(error);
  });
});
