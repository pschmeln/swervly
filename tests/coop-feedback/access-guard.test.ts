import { readdirSync, readFileSync, statSync } from "node:fs";
import { join, relative, sep } from "node:path";
import { describe, expect, it } from "vitest";

/**
 * R1 guard: only these files may read coop_feedback. Every advisor-facing path (the advisor page,
 * P5's student view, P6's stats, P7's chatbot tools) must go through
 * src/features/coop-feedback/advisor.ts, which never returns the author. Adding a file here is a
 * privacy decision: a founder reviews it.
 */
const ALLOWED = new Set([
  "src/db/schema.ts", // the table
  "src/features/advisors/exports.ts", // the student's own export, filtered by author_user_id
  "src/features/coop-feedback/server.ts", // the student's own items, filtered by author_user_id
  "src/features/coop-feedback/advisor.ts", // the only advisor-facing read
]);

function files(dir: string): string[] {
  return readdirSync(dir).flatMap((name) => {
    const path = join(dir, name);
    return statSync(path).isDirectory() ? files(path) : /\.(ts|tsx)$/.test(name) ? [path] : [];
  });
}

const sources = files("src").map((path) => ({ path: relative(".", path).split(sep).join("/"), text: readFileSync(path, "utf8") }));

describe("who can read coop_feedback", () => {
  it("only the allowed files import the table or name it in SQL", () => {
    const readers = sources
      .filter(({ text }) => /import\s*\{[^}]*\bcoopFeedback\b[^}]*\}\s*from\s*"@\/db\/schema"/.test(text) || /\bcoop_feedback\b/.test(text))
      .map(({ path }) => path)
      // rate.ts only uses "coop_feedback" as its rate-bucket action name.
      .filter((path) => path !== "src/features/coop-feedback/rate.ts");
    expect(readers.filter((path) => !ALLOWED.has(path))).toEqual([]);
  });

  it("the advisor's student detail (today's student view) never reads coop_feedback", () => {
    for (const path of ["src/features/advisors/access.ts", "src/features/advisors/roster.ts", "src/features/advisors/components/student-detail.tsx"]) {
      const text = sources.find((source) => source.path === path)!.text;
      expect(text).not.toMatch(/coopFeedback\b|coop_feedback|coop-feedback\/(server|advisor)/);
    }
  });

  it("advisor.ts reads author_user_id only inside the salted key and the users join", () => {
    const text = sources.find((source) => source.path === "src/features/coop-feedback/advisor.ts")!.text;
    const uses = text.match(/coopFeedback\.authorUserId/g) ?? [];
    expect(uses).toHaveLength(2);
    expect(text).toContain("md5(${coopFeedback.authorUserId}::text || ${salt})");
    expect(text).toContain("eq(users.id, coopFeedback.authorUserId)");
  });
});
