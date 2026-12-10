import { renderToStaticMarkup } from "react-dom/server";
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { User } from "@/db/schema";

/**
 * P5: Settings offers "Stop sharing with advisors" only while the student still has a live grant
 * from the old opt-in (the 403 grant_closed message points there). The card is the agree screen's
 * own component, and it posts to /api/advisors/stop-sharing, which revokes only the signed-in
 * student's grants.
 */

const STUDENT_A = "00000000-0000-4000-8000-0000000000a1";
const STUDENT_B = "00000000-0000-4000-8000-0000000000b2";

const state = vi.hoisted(() => ({ live: false, user: null as unknown as User, captured: [] as { sql: string; params: unknown[] }[] }));

vi.mock("next/headers", () => ({ headers: async () => new Headers({ host: "app.swervly.com" }) }));
vi.mock("next/navigation", async (importOriginal) => ({
  ...(await importOriginal<typeof import("next/navigation")>()),
  useRouter: () => ({ push() {}, refresh() {} }),
}));
vi.mock("@/lib/auth", () => ({
  requireUser: async () => state.user,
  apiUser: async () => state.user,
}));
vi.mock("@/features/profile/referrals", () => ({ referralSummary: async () => ({ points: 0, finishedOnboardings: 0 }) }));
vi.mock("@/features/profile/components/settings-form", () => ({ SettingsForm: () => null }));
// The real access module, with a SQL-capturing database: hasLiveAdvisorGrant and stopAllAdvisorSharing run for real.
vi.mock("@/db", async () => {
  const { drizzle } = await import("drizzle-orm/pg-proxy");
  const db = drizzle(async (sql, params) => {
    state.captured.push({ sql, params });
    if (sql.includes('from "advisor_grants"')) return { rows: state.live && params.includes(STUDENT_A) ? [[1]] : [] };
    return { rows: [] };
  });
  return { db };
});
vi.mock("@/features/advisors/access", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/features/advisors/access")>()),
  studentAdvisorState: async () => ({ school: null, status: "never", advisorNames: [], onRoster: false, log: [] }),
}));

const { default: SettingsPage } = await import("@/app/(app)/settings/page");
const { POST: stopSharingPost } = await import("@/app/api/advisors/stop-sharing/route");
const { STOP_SHARING_LINE } = await import("@/features/advisors/components/stop-sharing-card");

beforeEach(() => {
  state.live = false;
  state.captured.length = 0;
  state.user = { id: STUDENT_A, email: "a@mail.uc.edu", school: "mail.uc.edu", referralCode: "x", shareFreeTextDefault: false } as User;
});

describe("Stop sharing in Settings", () => {
  it("is shown when the student still has a live grant from the old opt-in", async () => {
    state.live = true;
    const html = renderToStaticMarkup(await SettingsPage());
    expect(html).toContain("Stop sharing with advisors");
    expect(html).toContain(STOP_SHARING_LINE.replace(/'/g, "&#x27;"));
  });

  it("is hidden without a live grant", async () => {
    const html = renderToStaticMarkup(await SettingsPage());
    expect(html).not.toContain("Stop sharing with advisors");
  });

  it("the live-grant check is for the signed-in student only", async () => {
    await SettingsPage();
    const check = state.captured.find((statement) => statement.sql.includes('from "advisor_grants"'))!;
    expect(check.params).toContain(STUDENT_A);
    expect(check.params).not.toContain(STUDENT_B);
  });

  it("stop-sharing revokes only the signed-in student's own grants, whatever the body says", async () => {
    const request = new Request("http://localhost/api/advisors/stop-sharing", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ stop: true, studentUserId: STUDENT_B, userId: STUDENT_B }),
    });
    const response = await stopSharingPost(request, { params: Promise.resolve({}) });
    expect(response.status).toBe(200);
    const writes = state.captured.filter((statement) => /^(update|insert|delete)/.test(statement.sql));
    expect(writes).toHaveLength(1);
    expect(writes[0]!.sql).toMatch(/^update "advisor_grants" set "revoked_at" = now\(\) where \("advisor_grants"\."student_user_id" = \$1 and "advisor_grants"\."revoked_at" is null\)$/);
    expect(writes[0]!.params).toEqual([STUDENT_A]);
  });
});
