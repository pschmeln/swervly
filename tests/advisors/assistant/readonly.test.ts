import { readFileSync } from "node:fs";
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { User } from "@/db/schema";

// server-only throws outside the Next bundler; @/lib/ai/tool imports it.
vi.mock("server-only", () => ({}));

/**
 * The read-only client is the only database the tools read. A missing
 * ADVISOR_READONLY_DATABASE_URL fails closed and never opens DATABASE_URL.
 */

const neonCalls = vi.hoisted(() => ({ urls: [] as string[] }));

vi.mock("@neondatabase/serverless", () => ({
  neon: (url: string) => {
    neonCalls.urls.push(url);
    const query = () => Promise.resolve({ rows: [] });
    return Object.assign(query, {
      query,
      transaction: async () => [],
      unsafe: () => "",
    });
  },
}));

import { createAdvisorTools } from "@/features/advisors/assistant/tools";

const SENTINEL = "postgres://sentinel.invalid/writer";
const user = { id: "00000000-0000-4000-8000-0000000000ad", email: "advisor@uc.edu", school: "uc.edu" } as User;
const options = { toolCallId: "t", messages: [], context: {} } as never;
const studentId = "00000000-0000-4000-8000-0000000000a1";

beforeEach(() => {
  neonCalls.urls.length = 0;
  process.env.DATABASE_URL = SENTINEL;
  delete process.env.ADVISOR_READONLY_DATABASE_URL;
});

describe("no fallback: without ADVISOR_READONLY_DATABASE_URL every tool throws unavailable", () => {
  it("throws unavailable and does not open DATABASE_URL", async () => {
    const tools = createAdvisorTools(user);
    const calls = [
      tools.listStudents.execute!({}, options),
      tools.getStudent.execute!({ studentId }, options),
      tools.cohortStats.execute!({ measure: "students", groupBy: "none" }, options),
      tools.skillGaps.execute!({}, options),
      tools.projects.execute!({}, options),
      tools.reviews.execute!({}, options),
      tools.anonymousFeedback.execute!({}, options),
    ];
    for (const call of calls) {
      await expect(call).rejects.toMatchObject({ code: "unavailable" });
    }
    expect(neonCalls.urls).not.toContain(SENTINEL);
    expect(neonCalls.urls).toHaveLength(0);
  });

  it("does not read DATABASE_URL in the read-only client", () => {
    const source = readFileSync("src/db/advisor-readonly.ts", "utf8");
    expect(source).not.toMatch(/process\.env\.DATABASE_URL/);
  });
});
