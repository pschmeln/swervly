import { describe, expect, it, vi } from "vitest";
import type { User } from "@/db/schema";

/**
 * /api/advisors/stop-sharing (the agree screen's "Stop sharing with advisors") revokes only the
 * signed-in student's own grants. The real route and the real stopAllAdvisorSharing, with a
 * SQL-capturing database; the body can't name anyone else.
 */

const STUDENT_A = "00000000-0000-4000-8000-0000000000a1";
const STUDENT_B = "00000000-0000-4000-8000-0000000000b2";

const state = vi.hoisted(() => ({ captured: [] as { sql: string; params: unknown[] }[] }));

vi.mock("@/lib/auth", () => ({
  apiUser: async () => ({ id: STUDENT_A, email: "a@mail.uc.edu", school: "mail.uc.edu" }) as User,
}));
vi.mock("@/db", async () => {
  const { drizzle } = await import("drizzle-orm/pg-proxy");
  return {
    db: drizzle(async (sql, params) => {
      state.captured.push({ sql, params });
      return { rows: [] };
    }),
  };
});

const { POST: stopSharingPost } = await import("@/app/api/advisors/stop-sharing/route");

describe("stop sharing", () => {
  it("revokes only the signed-in student's own grants, whatever the body says", async () => {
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
    expect(JSON.stringify(state.captured)).not.toContain(STUDENT_B);
  });
});
