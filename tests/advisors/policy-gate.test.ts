import { readdirSync, readFileSync, statSync } from "node:fs";
import { join, relative, sep } from "node:path";
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { User } from "@/db/schema";

/**
 * P5: an approved advisor below the current privacy version gets the agree screen on /advisors
 * pages (before any query, so no view-log row is written) and 403 policy_outdated on the advisor
 * API routes. Real requireUser / apiUser and real pages and handlers; only Clerk, the users lookup
 * and the advisor functions are mocked. Any advisor function call fails the test.
 */

const mocks = vi.hoisted(() => ({
  row: { current: null as User | null },
  selects: { count: 0 },
  advisorCalls: [] as string[],
}));

vi.mock("next/navigation", () => ({
  redirect: (url: string): never => {
    throw new Error(`NEXT_REDIRECT:${url}`);
  },
  notFound: (): never => {
    throw new Error("NEXT_NOT_FOUND");
  },
  unstable_rethrow: vi.fn(),
}));
vi.mock("next/headers", () => ({ headers: async () => new Headers({ "x-vercel-id": `req-${crypto.randomUUID()}` }) }));
vi.mock("@clerk/nextjs/server", () => ({
  auth: async () => ({ userId: "user_advisor" }),
  clerkClient: async () => ({ users: { getUser: vi.fn() } }),
}));
vi.mock("@/lib/orphan-account", () => ({ reclaimOrphanedEmail: vi.fn() }));
// Only the users lookup by Clerk id is answered. Every select is counted.
vi.mock("@/db", () => ({
  db: {
    select: () => {
      mocks.selects.count += 1;
      return { from: () => ({ where: () => ({ limit: async () => (mocks.row.current ? [mocks.row.current] : []) }) }) };
    },
  },
}));
const spy = (name: string) => async () => {
  mocks.advisorCalls.push(name);
  throw new Error(`advisor function ${name} must not run`);
};
vi.mock("@/features/advisors/server", () => ({
  advisorStateFor: spy("advisorStateFor"),
  requireApprovedAdvisor: spy("requireApprovedAdvisor"),
  requestAdvisorAccess: spy("requestAdvisorAccess"),
}));
vi.mock("@/features/advisors/access", () => ({
  viewStudent: spy("viewStudent"),
  stopAllAdvisorSharing: spy("stopAllAdvisorSharing"),
}));
vi.mock("@/features/advisors/roster", () => ({ advisorDashboard: spy("advisorDashboard"), changeRoster: spy("changeRoster") }));

const { default: AdvisorsPage } = await import("@/app/(app)/advisors/page");
const { default: AdvisorStudentPage } = await import("@/app/(app)/advisors/students/[id]/page");
const { POST: rosterPost } = await import("@/app/api/advisors/roster/route");
const { POST: requestPost } = await import("@/app/api/advisors/request/route");
const { POST: grantPost } = await import("@/app/api/advisors/grant/route");
const { GRANT_CLOSED_MESSAGE } = await import("@/features/advisors/copy");

const agreedAt = new Date("2026-11-22T00:00:00.000Z");
function advisorBelowV5(): User {
  return {
    id: "00000000-0000-4000-8000-0000000000ad",
    clerkId: "user_advisor",
    email: "advisor@uc.edu",
    school: "uc.edu",
    consentPrivacyAt: agreedAt,
    privacyPolicyVersion: 4,
    onboardedAt: agreedAt,
    consentDataUseAt: agreedAt,
  } as User;
}

const ctx = { params: Promise.resolve({}) };
const post = (url: string, body: unknown) =>
  new Request(`http://localhost${url}`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) });

beforeEach(() => {
  mocks.row.current = advisorBelowV5();
  mocks.selects.count = 0;
  mocks.advisorCalls.length = 0;
});

describe("advisor below the current policy version", () => {
  it("gets the agree screen on /advisors before any advisor query", async () => {
    await expect(AdvisorsPage({ searchParams: Promise.resolve({}) })).rejects.toThrow("NEXT_REDIRECT:/privacy-update");
    expect(mocks.advisorCalls).toEqual([]);
    expect(mocks.selects.count).toBe(1); // the users row by Clerk id, nothing else
  });

  it("gets the agree screen on a student page before any access check or view-log write", async () => {
    const params = Promise.resolve({ id: "00000000-0000-4000-8000-0000000000a1" });
    await expect(AdvisorStudentPage({ params })).rejects.toThrow("NEXT_REDIRECT:/privacy-update");
    expect(mocks.advisorCalls).toEqual([]);
    expect(mocks.selects.count).toBe(1);
  });

  it.each([
    ["roster", () => rosterPost(post("/api/advisors/roster", { action: "clear" }), ctx)],
    ["request", () => requestPost(post("/api/advisors/request", { displayName: "Pat Lee" }), ctx)],
    ["grant", () => grantPost(post("/api/advisors/grant", { schoolId: "00000000-0000-4000-8000-0000000000c1", share: true, version: 1 }), ctx)],
  ])("gets 403 policy_outdated from /api/advisors/%s", async (_name, call) => {
    const response = await call();
    expect(response.status).toBe(403);
    expect(await response.json()).toMatchObject({ error: { code: "policy_outdated" } });
    expect(mocks.advisorCalls).toEqual([]);
  });
});

describe("the old opt-in route", () => {
  it.each([
    ["turning sharing on", { schoolId: "00000000-0000-4000-8000-0000000000c1", share: true, version: 1 }],
    ["turning sharing off", { schoolId: "00000000-0000-4000-8000-0000000000c1", share: false }],
    ["an empty body", {}],
  ])("refuses a v5 student %s with 403 grant_closed and writes nothing", async (_name, body) => {
    mocks.row.current = { ...advisorBelowV5(), email: "student@mail.uc.edu", school: "mail.uc.edu", privacyPolicyVersion: 5 };
    const response = await grantPost(post("/api/advisors/grant", body), ctx);
    expect(response.status).toBe(403);
    expect(await response.json()).toMatchObject({ error: { code: "grant_closed", message: GRANT_CLOSED_MESSAGE } });
    expect(mocks.advisorCalls).toEqual([]);
    expect(mocks.selects.count).toBe(1); // the users row; the db mock has no insert or update at all
  });

  it("a body that isn't JSON gets the parser's 400 and writes nothing", async () => {
    mocks.row.current = { ...advisorBelowV5(), email: "student@mail.uc.edu", school: "mail.uc.edu", privacyPolicyVersion: 5 };
    const request = new Request("http://localhost/api/advisors/grant", { method: "POST", headers: { "content-type": "application/json" }, body: "not json{" });
    const response = await grantPost(request, ctx);
    expect(response.status).toBe(400);
    expect(await response.json()).toMatchObject({ error: { code: "invalid_body" } });
    expect(mocks.advisorCalls).toEqual([]);
    expect(mocks.selects.count).toBe(1);
  });

  it("the message is exactly the approved wording", () => {
    expect(GRANT_CLOSED_MESSAGE).toBe("This setting no longer exists.");
  });
});

// ---- Source check: every advisor page, server action and API route is behind the gate -----------

function files(dir: string): string[] {
  return readdirSync(dir).flatMap((name) => {
    const path = join(dir, name);
    return statSync(path).isDirectory() ? files(path) : /\.(ts|tsx)$/.test(name) ? [path] : [];
  });
}
const sources = (dir: string) => files(dir).map((path) => ({ path: relative(".", path).split(sep).join("/"), text: readFileSync(path, "utf8") }));

describe("every advisor entry point calls the policy gate first", () => {
  it("each /advisors page awaits requireAdvisorPageUser before anything else", () => {
    const pages = sources("src/app/(app)/advisors").filter(({ path }) => path.endsWith("/page.tsx"));
    expect(pages.length).toBeGreaterThanOrEqual(2);
    for (const { path, text } of pages) {
      const body = text.slice(text.indexOf("export default async function"));
      const firstAwait = body.match(/await\s+([\s\S]{0,80})/)?.[1] ?? "";
      // The gate is the first await: alone, or in a Promise.all whose only other member is the route's
      // `params` promise (no query can start next to it).
      expect(firstAwait, path).toMatch(/^(requireAdvisorPageUser\(\)|Promise\.all\(\[requireAdvisorPageUser\(\),\s*params\]\))/);
      expect(firstAwait, path).not.toMatch(/^Promise\.all\(\[(?!requireAdvisorPageUser\(\),\s*params\])/);
      expect(text, path).not.toMatch(/\brequireUser\(|\brequireOnboardedUser\(/);
    }
  });

  it("each server action under /advisors starts with requireAdvisorPageUser (none exist today)", () => {
    const actionFiles = [...sources("src/app/(app)/advisors"), ...sources("src/features/advisors")].filter(({ text }) => /^\s*["']use server["']/m.test(text));
    for (const { path, text } of actionFiles) {
      const actions = [...text.matchAll(/export\s+async\s+function\s+\w+\s*\([^)]*\)[^{]*\{\s*([^;]*;)/g)];
      expect(actions.length, path).toBeGreaterThan(0);
      for (const [, first] of actions) expect(first, path).toMatch(/await\s+requireAdvisorPageUser\(\)/);
    }
  });

  it("each advisor API route uses apiUser or apiOnboardedUser; only stop-sharing lets an outdated policy through", () => {
    const routes = sources("src/app/api/advisors").filter(({ path }) => path.endsWith("/route.ts"));
    expect(routes.length).toBeGreaterThanOrEqual(4);
    for (const { path, text } of routes) {
      expect(text, path).toMatch(/await\s+(apiUser|apiOnboardedUser)\(/);
      if (path !== "src/app/api/advisors/stop-sharing/route.ts") expect(text, path).not.toContain("allowOutdatedPolicy");
    }
  });
});
