import type { Table } from "drizzle-orm";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { DELETE } from "@/app/api/account/route";
import {
  communityHelpful,
  communityReports,
  employers,
  feedback,
  majorSubmissions,
  skills,
  type User,
} from "@/db/schema";
import { exportCallerOwnedRows } from "@/features/profile/server";
import { PRIVACY_POLICY_VERSION } from "@/features/privacy/policy-version";
import { db as memoryDb, memoryUsers, resetMemory, seedMemory } from "../review/memory-db";

/**
 * Export and delete take the caller from the session. User B must not receive or change user A's rows.
 * The memory database applies the WHERE clause, so a missing user id filter shows up as A's data.
 */

vi.mock("server-only", () => ({}));

const mocks = vi.hoisted(() => ({
  apiUser: vi.fn(),
  clerkClient: vi.fn(),
  deleteUser: vi.fn(),
}));

vi.mock("@/lib/auth", () => ({
  apiUser: mocks.apiUser,
}));

vi.mock("@clerk/nextjs/server", () => ({
  clerkClient: mocks.clerkClient,
}));

vi.mock("@/db", async () => {
  const memory = await import("../review/memory-db");
  return { db: memory.db };
});

vi.mock("@/features/community/server", () => ({
  exportCommunity: async () => ({ posts: [], comments: [] }),
  communityAccountDeletion: () => [],
}));

const USER_A = "11111111-1111-4111-8111-111111111111";
const USER_B = "22222222-2222-4222-8222-222222222222";
const createdAt = new Date("2026-03-01T00:00:00.000Z");

const ids = {
  feedbackA: "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaa1",
  feedbackB1: "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbb1",
  feedbackB2: "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbb2",
  majorA: "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaa2",
  majorBPending: "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbb3",
  majorBApproved: "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbb4",
  helpfulA: "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaa3",
  helpfulB: "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbb5",
  reportA: "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaa4",
  reportB: "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbb6",
  postA: "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaa7",
  postB: "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbb10",
  employerA: "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaa5",
  employerBPending: "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbb7",
  employerBApproved: "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbb8",
  employerUnowned: "cccccccc-cccc-4ccc-8ccc-ccccccccccc1",
  skillA: "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaa6",
  skillBPending: "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbb9",
  skillBApproved: "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbb11",
} as const;

function userRow(id: string, clerkId: string, email: string): User {
  return {
    id,
    clerkId,
    email,
    major: null,
    year: null,
    consentPrivacyAt: new Date("2026-02-01T00:00:00.000Z"),
    consentDataUseAt: new Date("2026-02-01T00:00:00.000Z"),
    shareReviewsConsentAt: null,
    shareReviewsConsentVersion: null,
    privacyPolicyVersion: PRIVACY_POLICY_VERSION,
    communityTermsVersion: null,
    communityTermsAt: null,
    onboardedAt: new Date("2026-02-02T00:00:00.000Z"),
    school: "mail.uc.edu",
    invitedByUserId: null,
    referralCode: id.replaceAll("-", ""),
    shareFreeTextDefault: false,
    majorSource: null,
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

const userA = userRow(USER_A, "user_aaaaaaaa", "a.student@mail.uc.edu");
const userB = userRow(USER_B, "user_bbbbbbbb", "b.student@mail.uc.edu");

function seedBoth() {
  resetMemory();
  seedMemory("users", [userA, userB]);
  seedMemory("feedback", [
    { id: ids.feedbackA, userId: USER_A, page: "/a", message: "note-from-a", createdAt: "2026-04-01T00:00:00.000Z" },
    { id: ids.feedbackB1, userId: USER_B, page: "/b", message: "note-from-b-1", createdAt: "2026-04-03T00:00:00.000Z" },
    { id: ids.feedbackB2, userId: USER_B, page: "/b2", message: "note-from-b-2", createdAt: "2026-04-02T00:00:00.000Z" },
  ]);
  seedMemory("major_submissions", [
    {
      id: ids.majorA,
      userId: USER_A,
      rawName: "Major A",
      normalizedName: "major a",
      status: "pending",
      catalogId: null,
      mergedIntoName: null,
      createdAt: "2026-04-01T00:00:00.000Z",
      updatedAt: "2026-04-01T00:00:00.000Z",
    },
    {
      id: ids.majorBPending,
      userId: USER_B,
      rawName: "Major B pending",
      normalizedName: "major b pending",
      status: "pending",
      catalogId: null,
      mergedIntoName: null,
      createdAt: "2026-04-02T00:00:00.000Z",
      updatedAt: "2026-04-02T00:00:00.000Z",
    },
    {
      id: ids.majorBApproved,
      userId: USER_B,
      rawName: "Major B approved",
      normalizedName: "major b approved",
      status: "approved",
      catalogId: null,
      mergedIntoName: null,
      createdAt: "2026-04-03T00:00:00.000Z",
      updatedAt: "2026-04-03T00:00:00.000Z",
    },
  ]);
  seedMemory("community_helpful", [
    { id: ids.helpfulA, userId: USER_A, postId: ids.postA, commentId: null, createdAt: "2026-04-01T00:00:00.000Z" },
    { id: ids.helpfulB, userId: USER_B, postId: ids.postB, commentId: null, createdAt: "2026-04-02T00:00:00.000Z" },
  ]);
  seedMemory("community_reports", [
    {
      id: ids.reportA,
      reporterUserId: USER_A,
      postId: ids.postB,
      commentId: null,
      reason: "spam",
      createdAt: "2026-04-01T00:00:00.000Z",
      resolvedAt: null,
    },
    {
      id: ids.reportB,
      reporterUserId: USER_B,
      postId: ids.postA,
      commentId: null,
      reason: "off_topic",
      createdAt: "2026-04-02T00:00:00.000Z",
      resolvedAt: "2026-05-01T00:00:00.000Z",
    },
  ]);
  seedMemory("employers", [
    employer(ids.employerA, "A Corp", "pending", USER_A),
    employer(ids.employerBPending, "B Pending Co", "pending", USER_B),
    employer(ids.employerBApproved, "B Approved Co", "approved", USER_B),
    employer(ids.employerUnowned, "No Owner Co", "pending", null),
  ]);
  seedMemory("skills", [
    skill(ids.skillA, "Skill A", "pending", USER_A),
    skill(ids.skillBPending, "Skill B", "pending", USER_B),
    skill(ids.skillBApproved, "Skill B approved", "approved", USER_B),
  ]);
}

function employer(id: string, name: string, status: string, createdByUserId: string | null) {
  return {
    id,
    name,
    normalizedName: name.toLowerCase(),
    aliases: [],
    industry: null,
    city: "Cincinnati",
    status,
    createdByUserId,
    createdAt: "2026-04-01T00:00:00.000Z",
  };
}

function skill(id: string, name: string, status: string, createdByUserId: string | null) {
  return {
    id,
    name,
    normalizedName: name.toLowerCase(),
    kind: "technical",
    status,
    createdByUserId,
    createdAt: "2026-04-01T00:00:00.000Z",
  };
}

async function rowsOf(table: Table): Promise<Record<string, unknown>[]> {
  const rows = await memoryDb.select().from(table);
  return rows as Record<string, unknown>[];
}

describe("account export and delete stay on the caller", () => {
  beforeEach(() => {
    seedBoth();
    mocks.apiUser.mockReset();
    mocks.clerkClient.mockReset();
    mocks.deleteUser.mockReset();
    mocks.deleteUser.mockResolvedValue(undefined);
    mocks.clerkClient.mockImplementation(async () => ({ users: { deleteUser: mocks.deleteUser } }));
    vi.spyOn(console, "error").mockImplementation(() => {});
  });

  it("exports only the caller's feedback, submissions, marks, reports, and pending names", async () => {
    const exported = await exportCallerOwnedRows(USER_B);
    const text = JSON.stringify(exported);

    expect(exported.teamFeedback.map((row) => row.id)).toEqual([ids.feedbackB2, ids.feedbackB1]);
    expect(exported.majorSubmissions.map((row) => row.id)).toEqual([ids.majorBPending, ids.majorBApproved]);
    expect(exported.helpfulMarks).toEqual([
      { id: ids.helpfulB, postId: ids.postB, commentId: null, createdAt: "2026-04-02T00:00:00.000Z" },
    ]);
    expect(exported.reportsSubmitted).toEqual([
      {
        id: ids.reportB,
        postId: ids.postA,
        commentId: null,
        reason: "off_topic",
        createdAt: "2026-04-02T00:00:00.000Z",
        resolvedAt: "2026-05-01T00:00:00.000Z",
      },
    ]);
    expect(exported.reportsSubmitted.every((row) => !("reporterUserId" in row))).toBe(true);
    expect(exported.pendingEmployers).toEqual([
      {
        id: ids.employerBPending,
        name: "B Pending Co",
        normalizedName: "b pending co",
        industry: null,
        city: "Cincinnati",
        status: "pending",
        createdAt: "2026-04-01T00:00:00.000Z",
      },
    ]);
    expect(exported.pendingSkills).toEqual([
      {
        id: ids.skillBPending,
        name: "Skill B",
        normalizedName: "skill b",
        kind: "technical",
        status: "pending",
        createdAt: "2026-04-01T00:00:00.000Z",
      },
    ]);
    expect(text).not.toContain(USER_A);
    expect(text).not.toContain("note-from-a");
    expect(text).not.toContain(userA.email);
    expect(text).not.toContain("reporterUserId");
    expect(text).not.toContain("createdByUserId");
  });

  it("does not delete or export user A's rows when user B deletes their account", async () => {
    const before = {
      feedback: (await rowsOf(feedback)).filter((row) => row.userId === USER_A),
      majors: (await rowsOf(majorSubmissions)).filter((row) => row.userId === USER_A),
      helpful: (await rowsOf(communityHelpful)).filter((row) => row.userId === USER_A),
      reports: (await rowsOf(communityReports)).filter((row) => row.reporterUserId === USER_A),
      employers: (await rowsOf(employers)).filter((row) => row.createdByUserId === USER_A),
      skills: (await rowsOf(skills)).filter((row) => row.createdByUserId === USER_A),
    };
    mocks.apiUser.mockResolvedValue(userB);

    const response = await DELETE(
      new Request("http://localhost/api/account", {
        method: "DELETE",
        headers: { accept: "application/json", "content-type": "application/json" },
        body: JSON.stringify({ confirm: "DELETE", userId: USER_A, email: userA.email }),
      }),
      { params: Promise.resolve({}) },
    );

    expect(response.status).toBe(200);
    expect(mocks.deleteUser).toHaveBeenCalledWith(userB.clerkId);
    expect(memoryUsers().map((row) => row.id)).toEqual([USER_A]);
    expect((await rowsOf(feedback)).filter((row) => row.userId === USER_A)).toEqual(before.feedback);
    expect((await rowsOf(majorSubmissions)).filter((row) => row.userId === USER_A)).toEqual(before.majors);
    expect((await rowsOf(communityHelpful)).filter((row) => row.userId === USER_A)).toEqual(before.helpful);
    expect((await rowsOf(communityReports)).filter((row) => row.reporterUserId === USER_A)).toEqual(before.reports);
    expect((await rowsOf(employers)).filter((row) => row.createdByUserId === USER_A)).toEqual(before.employers);
    expect((await rowsOf(skills)).filter((row) => row.createdByUserId === USER_A)).toEqual(before.skills);
    expect(JSON.stringify(await response.json())).not.toContain(userA.email);
  });
});
