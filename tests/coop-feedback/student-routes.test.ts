import { readFileSync } from "node:fs";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { DELETE, PATCH } from "@/app/api/coop-feedback/[id]/route";
import { POST } from "@/app/api/coop-feedback/route";
import type { User } from "@/db/schema";
import { buildAdvisorFeedback, latestRelease, type AdvisorFeedbackRow } from "@/features/coop-feedback/release";
import { isLocked, listOwnCoopFeedback } from "@/features/coop-feedback/server";
import { PRIVACY_POLICY_VERSION } from "@/features/privacy/policy-version";
import { eq } from "drizzle-orm";
import { coopFeedback } from "@/db/schema";
import { db as memoryDb, memoryRows, resetMemory, seedMemory } from "../review/memory-db";

const auth = vi.hoisted(() => vi.fn());
// The daily limit is one SQL statement (tested in rate.test.ts). Here it is a counter per student
// that never goes down, like the real bucket.
const slots = vi.hoisted(() => ({ used: new Map<string, number>(), calls: [] as string[] }));

vi.mock("next/headers", () => ({ headers: async () => new Headers() }));
vi.mock("@clerk/nextjs/server", () => ({
  auth,
  clerkClient: async () => {
    throw new Error("clerk backend");
  },
}));
vi.mock("@/db", async () => ({ db: (await import("../review/memory-db")).db }));
vi.mock("@/features/coop-feedback/rate", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/features/coop-feedback/rate")>();
  const { ApiError } = await import("@/lib/api");
  return {
    ...actual,
    takeFeedbackSlot: async (userId: string) => {
      slots.calls.push(userId);
      const used = slots.used.get(userId) ?? 0;
      if (used >= actual.DAILY_FEEDBACK_LIMIT) throw new ApiError(429, "rate_limited", actual.RATE_LIMIT_MESSAGE);
      slots.used.set(userId, used + 1);
    },
  };
});

const ids = {
  userA: "11111111-1111-4111-8111-111111111111",
  userB: "22222222-2222-4222-8222-222222222222",
  userX: "33333333-3333-4333-8333-333333333333",
  userC: "33333333-3333-4333-8333-33333333333c",
  school: "44444444-4444-4444-8444-444444444444",
  otherSchool: "44444444-4444-4444-8444-444444444445",
  employer: "55555555-5555-4555-8555-555555555555",
  rotationA: "66666666-6666-4666-8666-666666666666",
  rotationB: "77777777-7777-4777-8777-777777777777",
} as const;

const createdAt = new Date("2026-03-01T00:00:00.000Z");

function userRow(id: string, clerkId: string, email: string, school: string): User {
  return {
    id,
    clerkId,
    email,
    major: "Computer Engineering",
    year: 3,
    consentPrivacyAt: createdAt,
    consentDataUseAt: createdAt,
    shareReviewsConsentAt: createdAt,
    shareReviewsConsentVersion: 1,
    privacyPolicyVersion: PRIVACY_POLICY_VERSION,
    communityTermsVersion: null,
    communityTermsAt: null,
    onboardedAt: createdAt,
    school,
    invitedByUserId: null,
    referralCode: `${id.slice(0, 8)}000000000000000000000000`,
    shareFreeTextDefault: false,
    majorSource: "catalog",
    customMajorText: null,
    majorSubmissionId: null,
    exploringMajors: false,
    dismissedCareerRoles: [],
    interestedCareerRoles: [],
    source: "early",
    createdAt,
    updatedAt: createdAt,
  };
}

function rotation(id: string, userId: string) {
  return {
    id,
    userId,
    employerId: ids.employer,
    roleTitle: "Controls Intern",
    termSeason: "fall",
    termYear: 2025,
    rotationNumber: 1,
    payHourly: null,
    wouldReturn: "yes",
    roleType: "design",
    source: "early",
    createdAt,
    updatedAt: createdAt,
  };
}

function seed() {
  resetMemory();
  slots.used.clear();
  slots.calls.length = 0;
  seedMemory("users", [
    userRow(ids.userA, "user_a", "a.student@mail.uc.edu", "mail.uc.edu"),
    userRow(ids.userB, "user_b", "b.student@mail.uc.edu", "mail.uc.edu"),
    userRow(ids.userX, "user_x", "x.student@nowhere.edu", "nowhere.edu"),
    userRow(ids.userC, "user_c", "c.student@mail.uc.edu", "mail.uc.edu"),
  ]);
  seedMemory("schools", [
    { id: ids.school, name: "University of Cincinnati", createdAt },
    { id: ids.otherSchool, name: "Ohio State", createdAt },
  ]);
  seedMemory("school_domains", [{ domain: "mail.uc.edu", schoolId: ids.school, createdAt }]);
  seedMemory("employers", [
    { id: ids.employer, name: "Medtronic", normalizedName: "medtronic", aliases: [], industry: null, city: null, status: "approved", createdByUserId: null, createdAt },
  ]);
  seedMemory("rotations", [rotation(ids.rotationA, ids.userA), rotation(ids.rotationB, ids.userB)]);
}

function signIn(clerkId: string | null) {
  auth.mockResolvedValue({ userId: clerkId });
}

const ctx = (id: string) => ({ params: Promise.resolve({ id }) });

function post(body: unknown) {
  return POST(new Request("http://localhost/api/coop-feedback", { method: "POST", body: JSON.stringify(body) }), { params: Promise.resolve({}) });
}

function patch(id: string, body: unknown) {
  return PATCH(new Request(`http://localhost/api/coop-feedback/${id}`, { method: "PATCH", body: JSON.stringify(body) }), ctx(id));
}

function remove(id: string) {
  return DELETE(new Request(`http://localhost/api/coop-feedback/${id}`, { method: "DELETE" }), ctx(id));
}

const valid = { employer: { kind: "rotation", rotationId: ids.rotationA }, category: "workload", body: "Too many hours.", showName: false };

async function sendAsA(body: unknown = valid): Promise<string> {
  signIn("user_a");
  const response = await post(body);
  expect(response.status).toBe(201);
  return ((await response.json()) as { data: { id: string } }).data.id;
}

beforeEach(seed);
afterEach(() => {
  delete process.env.FOUNDER_EMAILS;
});

describe("sending anonymous co-op feedback", () => {
  it("stores the item with the student's school from their email and the co-op's employer", async () => {
    const id = await sendAsA();
    const [row] = memoryRows("coop_feedback");
    expect(row).toMatchObject({ id, schoolId: ids.school, authorUserId: ids.userA, employerId: ids.employer, employerName: "Medtronic", status: "visible", showName: false });
  });

  it("ignores a schoolId or authorUserId in the body: the strict schema refuses it", async () => {
    signIn("user_a");
    const response = await post({ ...valid, schoolId: ids.otherSchool, authorUserId: ids.userB });
    expect(response.status).toBe(400);
    expect(memoryRows("coop_feedback")).toHaveLength(0);
  });

  it("another student's co-op id is not found, and nothing is stored", async () => {
    signIn("user_a");
    const response = await post({ ...valid, employer: { kind: "rotation", rotationId: ids.rotationB } });
    expect(response.status).toBe(404);
    expect(memoryRows("coop_feedback")).toHaveLength(0);
    expect(slots.calls).toHaveLength(0);
  });

  it("an 'other' name that matches a listed employer joins that employer's group", async () => {
    await sendAsA({ ...valid, employer: { kind: "other", name: "  MEDTRONIC Inc. " } });
    expect(memoryRows("coop_feedback")[0]).toMatchObject({ employerId: ids.employer, employerName: "Medtronic" });
  });

  it("an unlisted 'other' name is kept as typed, with no employer id", async () => {
    await sendAsA({ ...valid, employer: { kind: "other", name: "Tiny Robotics LLC" } });
    expect(memoryRows("coop_feedback")[0]).toMatchObject({ employerId: null, employerName: "Tiny Robotics LLC" });
  });

  it("a student whose email domain has no school gets a clear 404", async () => {
    signIn("user_x");
    const response = await post({ ...valid, employer: { kind: "other", name: "Medtronic" } });
    expect(response.status).toBe(404);
    expect(((await response.json()) as { error: { code: string } }).error.code).toBe("school_not_set_up");
    expect(memoryRows("coop_feedback")).toHaveLength(0);
  });

  it.each([
    ["empty text", { ...valid, body: "   " }],
    ["text over 2000 characters", { ...valid, body: "x".repeat(2001) }],
    ["an unknown category", { ...valid, category: "gossip" }],
    ["an empty 'other' name", { ...valid, employer: { kind: "other", name: " " } }],
    ["a missing showName", { employer: valid.employer, category: "pay", body: "Low." }],
  ])("refuses %s with 400", async (_label, body) => {
    signIn("user_a");
    expect((await post(body)).status).toBe(400);
    expect(memoryRows("coop_feedback")).toHaveLength(0);
  });

  it("signed out is 401", async () => {
    signIn(null);
    expect((await post(valid)).status).toBe(401);
  });

  it("the 6th item in a day is refused with 429 and not stored; deleting one doesn't give a slot back", async () => {
    const first = await sendAsA();
    for (let index = 0; index < 4; index += 1) await sendAsA();
    expect((await post(valid)).status).toBe(429);
    expect(memoryRows("coop_feedback")).toHaveLength(5);
    expect((await remove(first)).status).toBe(200);
    expect((await post(valid)).status).toBe(429);
    expect(memoryRows("coop_feedback")).toHaveLength(4);
  });
});

describe("a student's own items", () => {
  it("lists only the signed-in student's items, including ones an advisor hid, marked hidden", async () => {
    const mine = await sendAsA();
    signIn("user_b");
    await post({ ...valid, employer: { kind: "rotation", rotationId: ids.rotationB } });
    const rows = memoryRows("coop_feedback");
    await hideAsAdvisor(mine);
    const list = await listOwnCoopFeedback(ids.userA);
    expect(list.map((item) => item.id)).toEqual([mine]);
    expect(list[0]).toMatchObject({ hidden: true });
    expect(rows).toHaveLength(2);
  });

  it("the author can edit category, text and show-name; the hide stays", async () => {
    const id = await sendAsA();
    await hideAsAdvisor(id);
    const response = await patch(id, { category: "safety", body: "Edited.", showName: true });
    expect(response.status).toBe(200);
    expect(memoryRows("coop_feedback")[0]).toMatchObject({ category: "safety", body: "Edited.", showName: true, status: "hidden" });
  });

  it("cross-user: student B can't edit or delete student A's item (404) and A's row is unchanged", async () => {
    const id = await sendAsA();
    const before = memoryRows("coop_feedback");
    signIn("user_b");
    expect((await patch(id, { category: "pay", body: "Changed by B", showName: true })).status).toBe(404);
    expect((await remove(id)).status).toBe(404);
    expect(memoryRows("coop_feedback")).toEqual(before);
    expect(await listOwnCoopFeedback(ids.userB)).toEqual([]);
  });

  it("a malformed id is not found", async () => {
    signIn("user_a");
    expect((await remove("not-a-uuid")).status).toBe(404);
  });

  it("the author can delete their own item", async () => {
    const id = await sendAsA();
    expect((await remove(id)).status).toBe(200);
    expect(memoryRows("coop_feedback")).toHaveLength(0);
  });
});

/** What hideCoopFeedback writes, applied through the memory database. */
async function hideAsAdvisor(id: string) {
  await memoryDb.update(coopFeedback).set({ status: "hidden" }).where(eq(coopFeedback.id, id));
}

/** Anonymous items sent 30 days ago (always before the latest weekly release), or at `sentAt`. */
function seedSent(authors: string[], sentAt = new Date(Date.now() - 30 * 86_400_000), firstIndex = 0): string[] {
  const rows = authors.map((author, offset) => ({
    id: `99999999-9999-4999-8999-${String(firstIndex + offset).padStart(12, "0")}`,
    schoolId: ids.school,
    authorUserId: author,
    employerId: ids.employer,
    employerName: "Medtronic",
    category: "workload",
    body: `Released text ${firstIndex + offset}`,
    showName: false,
    status: "visible",
    createdAt: sentAt,
    updatedAt: sentAt,
  }));
  seedMemory("coop_feedback", rows);
  return rows.map((row) => row.id);
}

/** What the advisor page would show for the memory rows, by the same rules. */
function advisorBodies(): string[] {
  const rows: AdvisorFeedbackRow[] = memoryRows("coop_feedback")
    .filter((row) => row.status === "visible")
    .map((row) => ({
      id: row.id as string,
      employerId: row.employerId as string | null,
      employerListName: "Medtronic",
      employerName: row.employerName as string,
      category: row.category as string,
      body: row.body as string,
      showName: row.showName as boolean,
      createdAt: row.createdAt as Date,
      authorKey: row.authorUserId as string,
      email: null,
    }));
  return buildAdvisorFeedback(rows, new Date()).groups.flatMap((group) => group.items.map((item) => item.body));
}

describe("released anonymous items are locked", () => {
  it("editing a released anonymous item's text returns 409 and the advisor still sees the released text", async () => {
    const [mine] = seedSent([ids.userA, ids.userB, ids.userC]);
    expect(advisorBodies()).toContain("Released text 0");
    signIn("user_a");
    const response = await patch(mine, { category: "workload", body: "Rewritten", showName: false });
    expect(response.status).toBe(409);
    expect(((await response.json()) as { error: { code: string; message: string } }).error).toEqual({
      code: "already_released",
      message: "Locked after the weekly release: delete it and send a new one to change it.",
    });
    expect(memoryRows("coop_feedback").find((row) => row.id === mine)).toMatchObject({ body: "Released text 0", category: "workload" });
    expect(advisorBodies()).toContain("Released text 0");
    expect(advisorBodies()).not.toContain("Rewritten");
  });

  it("changing only the category of a released item is refused too", async () => {
    const [mine] = seedSent([ids.userA, ids.userB, ids.userC]);
    signIn("user_a");
    expect((await patch(mine, { category: "pay", body: "Released text 0", showName: false })).status).toBe(409);
  });

  it("the student can still tick 'show my name' on a released item, or delete it", async () => {
    const [mine] = seedSent([ids.userA, ids.userB, ids.userC]);
    signIn("user_a");
    expect((await patch(mine, { category: "workload", body: "Released text 0", showName: true })).status).toBe(200);
    expect(memoryRows("coop_feedback").find((row) => row.id === mine)).toMatchObject({ showName: true, body: "Released text 0" });
    expect((await remove(mine)).status).toBe(200);
  });

  it("an item sent since the latest Monday can still be edited", async () => {
    const id = await sendAsA();
    expect((await patch(id, { category: "pay", body: "Rewritten", showName: false })).status).toBe(200);
    expect(memoryRows("coop_feedback").find((row) => row.id === id)).toMatchObject({ body: "Rewritten", category: "pay" });
  });

  it("the student's list marks anonymous items sent before the latest Monday as locked, and only those", async () => {
    const [mine] = seedSent([ids.userA, ids.userB, ids.userC]);
    const fresh = await sendAsA();
    const list = await listOwnCoopFeedback(ids.userA);
    expect(list.find((item) => item.id === mine)?.locked).toBe(true);
    expect(list.find((item) => item.id === fresh)?.locked).toBe(false);
    expect(JSON.stringify(list)).not.toContain(ids.userB);
  });

  it("the lock is the student's own row and the clock: anonymous, not hidden, sent before the latest Monday", () => {
    const now = new Date("2026-12-09T12:00:00.000Z");
    const monday = latestRelease(now);
    const before = new Date(monday.getTime() - 1);
    expect(isLocked({ showName: false, status: "visible", createdAt: before }, now)).toBe(true);
    expect(isLocked({ showName: false, status: "visible", createdAt: monday }, now)).toBe(false);
    expect(isLocked({ showName: true, status: "visible", createdAt: before }, now)).toBe(false);
    expect(isLocked({ showName: false, status: "hidden", createdAt: before }, now)).toBe(false);
  });
});

describe("'show my name' is one-way (MAJ3, m2)", () => {
  it("unticking returns 409 'Delete it and send a new one.' and changes nothing", async () => {
    const id = await sendAsA({ ...valid, showName: true });
    const before = memoryRows("coop_feedback");
    const response = await patch(id, { category: "workload", body: "Too many hours.", showName: false });
    expect(response.status).toBe(409);
    expect(((await response.json()) as { error: { code: string; message: string } }).error).toEqual({
      code: "name_already_shown",
      message: "Delete it and send a new one.",
    });
    expect(memoryRows("coop_feedback")).toEqual(before);
  });

  it("an item the advisor saw signed never comes back as anonymous, so it can't count toward a threshold", async () => {
    const [signed] = seedSent([ids.userC]);
    signIn("user_c");
    expect((await patch(signed, { category: "workload", body: "Released text 0", showName: true })).status).toBe(200);
    expect((await patch(signed, { category: "workload", body: "Released text 0", showName: false })).status).toBe(409);
    expect(memoryRows("coop_feedback").find((row) => row.id === signed)).toMatchObject({ showName: true });
  });

  it("sign, edit, untick can't rewrite a locked anonymous item (m2)", async () => {
    const [mine] = seedSent([ids.userA, ids.userB, ids.userC]);
    signIn("user_a");
    expect((await patch(mine, { category: "workload", body: "Released text 0", showName: true })).status).toBe(200);
    expect((await patch(mine, { category: "workload", body: "Rewritten", showName: false })).status).toBe(409);
    expect(memoryRows("coop_feedback").find((row) => row.id === mine)).toMatchObject({ body: "Released text 0", showName: true });
  });
});

describe("advisors and founders can't send feedback (MAJ2)", () => {
  it("a founder gets 403, nothing is stored and no daily slot is used", async () => {
    process.env.FOUNDER_EMAILS = "a.student@mail.uc.edu";
    signIn("user_a");
    const response = await post(valid);
    expect(response.status).toBe(403);
    expect(((await response.json()) as { error: { code: string } }).error.code).toBe("advisors_cant_send");
    expect(memoryRows("coop_feedback")).toHaveLength(0);
    expect(slots.calls).toEqual([]);
  });

  for (const status of ["pending", "approved", "revoked"]) {
    it(`anyone with an advisor_accounts row (${status}) gets 403 and nothing is stored`, async () => {
      seedMemory("advisor_accounts", [{ userId: ids.userA, schoolId: ids.school, displayName: "Pat Lee", status, requestedAt: createdAt, decidedAt: null, decidedByUserId: null }]);
      signIn("user_a");
      expect((await post({ ...valid, employer: { kind: "other", name: "Medtronic" } })).status).toBe(403);
      expect(memoryRows("coop_feedback")).toHaveLength(0);
      expect(slots.calls).toEqual([]);
    });
  }

  it("another student's advisor row doesn't block a student", async () => {
    seedMemory("advisor_accounts", [{ userId: ids.userB, schoolId: ids.school, displayName: "Pat Lee", status: "approved", requestedAt: createdAt, decidedAt: null, decidedByUserId: null }]);
    await sendAsA();
  });
});

/**
 * MAJ4 and Grok's S1-S4: what student A can learn from their own list and from PATCH (409 vs 200).
 * Each case changes only OTHER students' rows; A's answers must be identical before and after.
 */
describe("the student side reveals nothing about other students' rows (MAJ4, S1-S4)", () => {
  const MONTH_AGO = () => new Date(Date.now() - 30 * 86_400_000);
  const WEEK_AGO = () => new Date(latestRelease(new Date()).getTime() - 3 * 86_400_000);

  /** Everything A can observe: the list (with locked), and what a text edit of each item returns. */
  async function observeAsA(): Promise<unknown> {
    const list = await listOwnCoopFeedback(ids.userA);
    const answers: Record<string, number> = {};
    const snapshot = memoryRows("coop_feedback");
    for (const item of list) {
      signIn("user_a");
      answers[item.id] = (await patch(item.id, { category: item.category, body: `${item.body} (probe)`, showName: item.showName })).status;
    }
    // Put A's rows back so every probe starts from the same state.
    resetCoopFeedback(snapshot);
    return { list: list.map(({ id, locked, hidden }) => ({ id, locked, hidden })), answers };
  }

  function resetCoopFeedback(rows: Record<string, unknown>[]) {
    const current = memoryRows("coop_feedback");
    for (const row of current) memoryDb.delete(coopFeedback).where(eq(coopFeedback.id, row.id as string)).execute();
    seedMemory("coop_feedback", rows);
  }

  function deleteRow(id: string) {
    memoryDb.delete(coopFeedback).where(eq(coopFeedback.id, id)).execute();
  }

  it("S1: a probe's lock doesn't depend on whether anyone else wrote that week", async () => {
    seedSent([ids.userB, ids.userC, ids.userX], MONTH_AGO(), 0); // an earlier released batch
    seedSent([ids.userA], WEEK_AGO(), 10); // A's probe, sent last week
    const alone = await observeAsA();
    seedSent([ids.userB, ids.userC], WEEK_AGO(), 20); // others wrote that same week
    expect(await observeAsA()).toEqual(alone);
    expect((alone as { list: { locked: boolean }[] }).list[0].locked).toBe(true);
  });

  it("S2: a colluding friend's delete doesn't change the probe's lock", async () => {
    const [probe] = seedSent([ids.userA], WEEK_AGO(), 10);
    const [friend, other] = seedSent([ids.userB, ids.userC], WEEK_AGO(), 20);
    const before = await observeAsA();
    deleteRow(friend);
    expect(await observeAsA()).toEqual(before);
    deleteRow(other);
    expect(await observeAsA()).toEqual(before);
    expect(probe).toBeDefined();
  });

  it("S3: other students' deletes and an advisor's hide don't change the lock", async () => {
    seedSent([ids.userA], MONTH_AGO(), 10);
    const [b, c] = seedSent([ids.userB, ids.userC], MONTH_AGO(), 20);
    const before = await observeAsA();
    await hideAsAdvisor(b);
    expect(await observeAsA()).toEqual(before);
    deleteRow(c);
    expect(await observeAsA()).toEqual(before);
  });

  it("S4: a released item disappearing doesn't change a held probe's lock (MAJ1 from the student side)", async () => {
    const released = seedSent([ids.userB, ids.userC, ids.userX], MONTH_AGO(), 0);
    const [probe] = seedSent([ids.userA], WEEK_AGO(), 10); // alone in its week, so advisors don't see it
    const before = await observeAsA();
    expect((before as { list: { id: string; locked: boolean }[] }).list.find((item) => item.id === probe)?.locked).toBe(true);
    await hideAsAdvisor(released[0]);
    expect(await observeAsA()).toEqual(before);
    deleteRow(released[1]);
    expect(await observeAsA()).toEqual(before);
  });

  it("server.ts never runs the release rules or reads rows by school", () => {
    const source = readFileSync("src/features/coop-feedback/server.ts", "utf8");
    expect(source).not.toMatch(/releasedAnonymous|buildAdvisorFeedback|releasedIdsAt/);
    expect(source).not.toMatch(/coopFeedback\.schoolId\)/);
    expect(source).not.toMatch(/eq\(coopFeedback\.schoolId/);
  });
});
