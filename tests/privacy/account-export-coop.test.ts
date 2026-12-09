import { describe, expect, it, vi } from "vitest";

/**
 * coop-feedback-in-every-export: a student's own anonymous co-op feedback is in exportAccount
 * for every user, not only for advisors.
 */

const USER_A = "11111111-1111-4111-8111-111111111111";
const FEEDBACK = { id: "f1", category: "workload", body: "text", showName: false, status: "visible" };

const mocks = vi.hoisted(() => ({ firstBatch: true }));

vi.mock("@/db", () => {
  const chain = (): Record<string, unknown> => {
    const c: Record<string, unknown> = { __rows: [] };
    for (const m of ["from", "where", "orderBy", "limit", "innerJoin", "leftJoin"]) c[m] = () => c;
    return c;
  };
  return {
    db: {
      select: () => chain(),
      batch: async (queries: { __rows?: unknown[] }[]) => {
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
  advisorChatExportQuery: () => ({ __rows: [] }),
}));
vi.mock("@/lib/ai/usage", () => ({ aiUsageExportQuery: () => ({ __rows: [] }) }));

import { exportAccount } from "@/features/profile/server";

describe("coop-feedback-in-every-export", () => {
  it("includes coop_feedback for a student with no advisor account", async () => {
    const data = await exportAccount(USER_A);
    expect(data.advisor.account).toBeNull();
    expect(data.aiAndFeedback.coopFeedback).toEqual([FEEDBACK]);
    expect(data.aiAndFeedback.aiUsage).toEqual([]);
    expect(data.aiAndFeedback.advisorChatMessages).toEqual([]);
  });
});
