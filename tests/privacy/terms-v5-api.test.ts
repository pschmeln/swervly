import { beforeEach, describe, expect, it, vi } from "vitest";
import type { User } from "@/db/schema";
import { INSTRUMENT, QUIZ_ITEMS } from "@/content/mini-ipip";
import { EMPTY_LOCATION, locationPayload } from "@/features/location/components/location-fields";
import { PRIVACY_POLICY_VERSION } from "@/features/privacy/policy-version";
import { MAJORS } from "@/lib/constants";

/**
 * Required acceptance (L5, privacy version 5) at the API: the real apiUser() and real route
 * handlers, with only Clerk, the users lookup and the save/delete functions mocked. An onboarded
 * student below v5 gets 403 policy_outdated everywhere except agree, /api/me, export and delete.
 */

const mocks = vi.hoisted(() => ({
  row: { current: null as User | null },
  exportAccount: vi.fn(),
  deleteAccount: vi.fn(),
  saveProfile: vi.fn(),
  saveAssessment: vi.fn(),
  saveShareDefault: vi.fn(),
  agreeToPolicy: vi.fn(),
  stopAllAdvisorSharing: vi.fn(),
  requestAdvisorAccess: vi.fn(),
}));

vi.mock("next/navigation", () => ({
  redirect: (url: string): never => {
    throw new Error(`NEXT_REDIRECT:${url}`);
  },
  unstable_rethrow: vi.fn(),
}));
vi.mock("next/headers", () => ({ headers: async () => new Headers({ "x-vercel-id": `req-${crypto.randomUUID()}` }) }));
vi.mock("@clerk/nextjs/server", () => ({
  auth: async () => ({ userId: "user_v4" }),
  clerkClient: async () => ({ users: { getUser: vi.fn() } }),
}));
vi.mock("@/lib/orphan-account", () => ({ reclaimOrphanedEmail: vi.fn() }));
vi.mock("@/db", () => ({
  db: {
    select: () => ({ from: () => ({ where: () => ({ limit: async () => (mocks.row.current ? [mocks.row.current] : []) }) }) }),
  },
}));
vi.mock("@/features/profile/server", () => ({
  exportAccount: mocks.exportAccount,
  deleteAccount: mocks.deleteAccount,
  saveProfile: mocks.saveProfile,
  saveAssessment: mocks.saveAssessment,
}));
vi.mock("@/features/profile/account-actions", () => ({ saveShareDefault: mocks.saveShareDefault }));
vi.mock("@/features/advisors/access", () => ({ stopAllAdvisorSharing: mocks.stopAllAdvisorSharing }));
vi.mock("@/features/advisors/server", () => ({ requestAdvisorAccess: mocks.requestAdvisorAccess }));
vi.mock("@/features/privacy/agree", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/features/privacy/agree")>()),
  agreeToPolicy: mocks.agreeToPolicy,
}));

const { GET: exportGet } = await import("@/app/api/account/export/route");
const { DELETE: accountDelete } = await import("@/app/api/account/route");
const { POST: agreePost } = await import("@/app/api/privacy/agree/route");
const { GET: meGet } = await import("@/app/api/me/route");
const { PUT: preferencesPut } = await import("@/app/api/account/preferences/route");
const { PUT: profilePut } = await import("@/app/api/profile/route");
const { POST: assessmentPost } = await import("@/app/api/assessment/route");
const { POST: stopSharingPost } = await import("@/app/api/advisors/stop-sharing/route");
const { POST: advisorRequestPost } = await import("@/app/api/advisors/request/route");

const ctx = { params: Promise.resolve({}) };
const ID = "00000000-0000-4000-8000-0000000000a4";

function user(overrides: Partial<User>): User {
  return {
    id: ID,
    clerkId: "user_v4",
    email: "student@mail.uc.edu",
    major: null,
    year: null,
    consentPrivacyAt: null,
    consentDataUseAt: null,
    shareReviewsConsentAt: null,
    shareReviewsConsentVersion: null,
    privacyPolicyVersion: null,
    communityTermsVersion: null,
    communityTermsAt: null,
    onboardedAt: null,
    school: "mail.uc.edu",
    invitedByUserId: null,
    referralCode: "0123456789abcdef0123456789abcdef",
    shareFreeTextDefault: false,
    majorSource: null,
    customMajorText: null,
    majorSubmissionId: null,
    exploringMajors: false,
    dismissedCareerRoles: [],
    interestedCareerRoles: [],
    source: "early",
    createdAt: new Date("2026-11-15T00:00:00.000Z"),
    updatedAt: new Date("2026-11-15T00:00:00.000Z"),
    ...overrides,
  };
}

const agreedAt = new Date("2026-11-22T00:00:00.000Z");
const v4Student = () => user({ consentPrivacyAt: agreedAt, consentDataUseAt: agreedAt, privacyPolicyVersion: 4, onboardedAt: agreedAt });
const v5Student = () => user({ consentPrivacyAt: agreedAt, consentDataUseAt: agreedAt, privacyPolicyVersion: PRIVACY_POLICY_VERSION, onboardedAt: agreedAt });

function json(method: string, url: string, body?: unknown): Request {
  return new Request(`http://localhost${url}`, {
    method,
    headers: { "content-type": "application/json" },
    ...(body === undefined ? {} : { body: JSON.stringify(body) }),
  });
}

const profileBody = {
  school: "University of Cincinnati",
  major: MAJORS[0],
  year: 3,
  goal: "industry",
  ...locationPayload({ ...EMPTY_LOCATION, openToAnywhere: true }),
  consentPrivacy: true,
  consentDataUse: true,
  consentShareReviews: false,
};
const quizBody = { instrument: INSTRUMENT, answers: Object.fromEntries(QUIZ_ITEMS.map((item) => [item.id, 3])) };

beforeEach(() => {
  for (const fn of [mocks.exportAccount, mocks.deleteAccount, mocks.saveProfile, mocks.saveAssessment, mocks.saveShareDefault, mocks.agreeToPolicy, mocks.stopAllAdvisorSharing, mocks.requestAdvisorAccess]) fn.mockReset();
  mocks.exportAccount.mockResolvedValue({ user: { id: ID } });
  mocks.saveProfile.mockResolvedValue({ saved: true });
  mocks.saveAssessment.mockResolvedValue({ saved: true });
  mocks.saveShareDefault.mockResolvedValue(undefined);
});

describe("a v4 student who hasn't agreed to v5", () => {
  beforeEach(() => {
    mocks.row.current = v4Student();
  });

  it("is refused by every other API route with policy_outdated, and nothing is saved", async () => {
    const response = await preferencesPut(json("PUT", "/api/account/preferences", { shareFreeTextDefault: true }), ctx);
    expect(response.status).toBe(403);
    expect((await response.json()).error.code).toBe("policy_outdated");
    expect(mocks.saveShareDefault).not.toHaveBeenCalled();
    const profile = await profilePut(json("PUT", "/api/profile", profileBody), ctx);
    expect(profile.status).toBe(403);
    expect(mocks.saveProfile).not.toHaveBeenCalled();
  });

  it("can export their data from the agree screen without agreeing", async () => {
    const response = await exportGet(json("GET", "/api/account/export"), ctx);
    expect(response.status).toBe(200);
    expect(response.headers.get("content-disposition")).toContain("attachment");
    expect(mocks.exportAccount).toHaveBeenCalledWith(ID);
    expect(mocks.agreeToPolicy).not.toHaveBeenCalled();
  });

  it("can delete their account from the agree screen without agreeing", async () => {
    const response = await accountDelete(json("DELETE", "/api/account", { confirm: "DELETE" }), ctx);
    expect(response.status).toBe(200);
    expect(mocks.deleteAccount).toHaveBeenCalledTimes(1);
    expect(mocks.deleteAccount.mock.calls[0]![0]).toMatchObject({ id: ID });
    expect(mocks.agreeToPolicy).not.toHaveBeenCalled();
  });

  it("can stop an old advisor opt-in from the agree screen without agreeing, for their own id only", async () => {
    const bad = await stopSharingPost(json("POST", "/api/advisors/stop-sharing", { stop: false }), ctx);
    expect(bad.status).toBe(400);
    expect(mocks.stopAllAdvisorSharing).not.toHaveBeenCalled();
    const response = await stopSharingPost(json("POST", "/api/advisors/stop-sharing", { stop: true, userId: "00000000-0000-4000-8000-0000000000bb" }), ctx);
    expect(response.status).toBe(200);
    expect(mocks.stopAllAdvisorSharing).toHaveBeenCalledWith(ID);
    expect(mocks.agreeToPolicy).not.toHaveBeenCalled();
  });

  it("can still read /api/me and agree, and agreeing records only their own id", async () => {
    expect((await meGet(json("GET", "/api/me"), ctx)).status).not.toBe(403);
    const stale = await agreePost(json("POST", "/api/privacy/agree", { version: 4 }), ctx);
    expect(stale.status).toBe(400);
    expect(mocks.agreeToPolicy).not.toHaveBeenCalled();
    const response = await agreePost(json("POST", "/api/privacy/agree", { version: PRIVACY_POLICY_VERSION }), ctx);
    expect(response.status).toBe(200);
    expect(mocks.agreeToPolicy).toHaveBeenCalledWith(ID);
  });
});

describe("students who are not refused", () => {
  it("a v5 student uses the API normally", async () => {
    mocks.row.current = v5Student();
    const response = await preferencesPut(json("PUT", "/api/account/preferences", { shareFreeTextDefault: true }), ctx);
    expect(response.status).toBe(200);
    expect(mocks.saveShareDefault).toHaveBeenCalledTimes(1);
  });

  it("a brand-new student can complete onboarding: save the profile, then the quiz", async () => {
    mocks.row.current = user({});
    const profile = await profilePut(json("PUT", "/api/profile", profileBody), ctx);
    expect(profile.status).toBe(200);
    expect(mocks.saveProfile).toHaveBeenCalledWith(ID, expect.objectContaining({ consentPrivacy: true }));
    // The profile save records the current version (privacyPolicySql), so the quiz step passes too.
    mocks.row.current = user({ consentPrivacyAt: new Date(), consentDataUseAt: new Date(), privacyPolicyVersion: PRIVACY_POLICY_VERSION });
    const quiz = await assessmentPost(json("POST", "/api/assessment", quizBody), ctx);
    expect(quiz.status).toBe(200);
    expect(mocks.saveAssessment).toHaveBeenCalledTimes(1);
  });

});

describe("v4 users who never finished onboarding are refused too (no onboarding exemption)", () => {
  it("a student midway through onboarding can't save the profile or the quiz under v4", async () => {
    mocks.row.current = user({ consentPrivacyAt: agreedAt, consentDataUseAt: agreedAt, privacyPolicyVersion: 4 });
    const profile = await profilePut(json("PUT", "/api/profile", profileBody), ctx);
    expect(profile.status).toBe(403);
    expect((await profile.json()).error.code).toBe("policy_outdated");
    const quiz = await assessmentPost(json("POST", "/api/assessment", quizBody), ctx);
    expect(quiz.status).toBe(403);
    expect(mocks.saveProfile).not.toHaveBeenCalled();
    expect(mocks.saveAssessment).not.toHaveBeenCalled();
  });

  it("an advisor who agreed under v4 and never onboarded is refused by advisor APIs until they agree", async () => {
    mocks.row.current = user({ consentPrivacyAt: agreedAt, privacyPolicyVersion: 4 });
    const response = await advisorRequestPost(json("POST", "/api/advisors/request", { displayName: "Pat Lee", agreePrivacy: true }), ctx);
    expect(response.status).toBe(403);
    expect((await response.json()).error.code).toBe("policy_outdated");
    expect(mocks.requestAdvisorAccess).not.toHaveBeenCalled();
  });
});
