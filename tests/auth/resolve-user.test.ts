import { ClerkAPIResponseError } from "@clerk/nextjs/errors";
import { NeonDbError } from "@neondatabase/serverless";
import { DrizzleQueryError } from "drizzle-orm";
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { User } from "@/db/schema";
import { unstable_rethrow } from "next/navigation";
import { apiUser, classifyResolveFailure, requireUser, resolveUser } from "@/lib/auth";
import { EMAIL_CONFLICT_MESSAGE, ROUTES } from "@/lib/constants";

const mocks = vi.hoisted(() => ({
  auth: vi.fn(),
  getUser: vi.fn(),
  insert: vi.fn(),
  selectLimit: vi.fn(),
  requestId: { current: "req" },
  reclaim: vi.fn(),
  redirect: vi.fn((url: string): never => {
    throw new Error(`NEXT_REDIRECT:${url}`);
  }),
}));

vi.mock("next/navigation", () => ({
  redirect: mocks.redirect,
  unstable_rethrow: vi.fn(),
}));

vi.mock("next/headers", () => ({
  headers: async () => new Headers({ "x-vercel-id": mocks.requestId.current }),
}));

vi.mock("@clerk/nextjs/server", () => ({
  auth: mocks.auth,
  clerkClient: async () => ({ users: { getUser: mocks.getUser } }),
}));

vi.mock("@clerk/nextjs/errors", async () => {
  const actual = await vi.importActual<typeof import("@clerk/nextjs/errors")>("@clerk/nextjs/errors");
  return {
    ClerkAPIResponseError: actual.ClerkAPIResponseError,
    isClerkAPIResponseError: actual.isClerkAPIResponseError,
  };
});

vi.mock("@/lib/orphan-account", () => ({ reclaimOrphanedEmail: mocks.reclaim }));

vi.mock("@/db", () => ({
    db: {
      insert: () => ({
        values: (values: { clerkId: string; email: string; referralCode?: string }) => ({
          onConflictDoNothing: (config?: unknown) => ({
            returning: () => mocks.insert(values, config),
          }),
        }),
      }),
    select: () => ({
      from: () => ({
        where: (condition: unknown) => ({
          limit: () => mocks.selectLimit(condition),
        }),
      }),
    }),
  },
}));

const clerkId = "user_new";
const email = "student@mail.uc.edu";

function userRow(overrides: Pick<User, "clerkId" | "email"> & Partial<User>): User {
  return {
    id: "00000000-0000-4000-8000-000000000001",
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
    school: null,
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

function uniqueViolation(constraint: string): DrizzleQueryError {
  const cause = new Error(`duplicate key value violates unique constraint "${constraint}"`);
  Object.assign(cause, { code: "23505", constraint });
  return new DrizzleQueryError(
    'insert into "users" ("clerk_id", "email") values ($1, $2) on conflict do nothing',
    [clerkId, email],
    cause,
  );
}

function clerkIdFromLookup(condition: unknown): string | undefined {
  const columns: string[] = [];
  const params: string[] = [];
  const visit = (node: unknown) => {
    if (!node || typeof node !== "object") return;
    if (Array.isArray(node)) {
      for (const item of node) visit(item);
      return;
    }
    const record = node as Record<string, unknown>;
    if (typeof record.name === "string" && typeof record.columnType === "string") {
      columns.push(record.name);
    }
    if (typeof record.value === "string" && "encoder" in record) params.push(record.value);
    if (Array.isArray(record.queryChunks)) visit(record.queryChunks);
  };
  visit(condition);
  if (!columns.includes("clerk_id") || columns.includes("email")) return undefined;
  return params[0];
}

type EmailVerificationStatus = "unverified" | "verified" | "transferable" | "failed" | "expired";

function signIn(
  id = clerkId,
  address = "Student@mail.uc.edu",
  verification: { status: EmailVerificationStatus } | null = { status: "verified" },
) {
  mocks.auth.mockResolvedValue({ userId: id });
  mocks.getUser.mockResolvedValue({
    id,
    primaryEmailAddress: { emailAddress: address, verification },
  });
}

describe("apiUser first sign-in", () => {
  const rows = new Map<string, User>();

  beforeEach(() => {
    rows.clear();
    mocks.requestId.current = `req-${crypto.randomUUID()}`;
    mocks.auth.mockReset();
    mocks.getUser.mockReset();
    mocks.insert.mockReset();
    mocks.selectLimit.mockReset();
    mocks.redirect.mockClear();
    mocks.reclaim.mockReset();
    mocks.reclaim.mockResolvedValue(false);
    signIn();
    mocks.selectLimit.mockImplementation(async (condition: unknown) => {
      const id = clerkIdFromLookup(condition);
      if (!id) return [...rows.values()];
      const row = rows.get(id);
      return row ? [row] : [];
    });
  });

  it("returns the new row when a concurrent insert loses on users_email_unique", async () => {
    const row = userRow({ clerkId, email });
    let attempts = 0;
    mocks.insert.mockImplementation(async (values: { clerkId: string; email: string; school?: string; referralCode?: string }, config?: unknown) => {
      expect(config).toBeUndefined();
      expect(values.clerkId).toBe(clerkId);
      expect(values.email).toBe(email);
      expect(values.school).toBe("mail.uc.edu");
      expect(values.referralCode).toMatch(/^[0-9a-f]{32}$/);
      attempts += 1;
      if (attempts === 1) {
        rows.set(values.clerkId, row);
        await new Promise((resolve) => setTimeout(resolve, 20));
        return;
      }
      throw uniqueViolation("users_email_unique");
    });

    const [first, second] = await Promise.all([apiUser(), apiUser()]);

    expect(attempts).toBe(2);
    expect(first).toEqual(row);
    expect(second).toEqual(row);
    expect(rows.size).toBe(1);
  });

  it("returns the existing row without calling Clerk for the user", async () => {
    const row = userRow({ clerkId, email, onboardedAt: new Date("2026-11-15T12:00:00.000Z") });
    rows.set(clerkId, row);

    await expect(apiUser()).resolves.toEqual(row);
    expect(mocks.getUser).not.toHaveBeenCalled();
    expect(mocks.insert).not.toHaveBeenCalled();
  });

  it("returns email_conflict and does not adopt a row owned by another clerk id", async () => {
    const errorSpy = vi.spyOn(console, "error").mockImplementation(() => {});
    const existing = userRow({
      id: "00000000-0000-4000-8000-000000000002",
      clerkId: "user_existing",
      email,
    });
    rows.set(existing.clerkId, existing);
    mocks.insert.mockRejectedValue(uniqueViolation("users_email_unique"));

    await expect(resolveUser()).resolves.toEqual({ status: "email_conflict" });
    await expect(requireUser()).rejects.toThrow(`NEXT_REDIRECT:${ROUTES.accountConflict}`);
    expect(mocks.redirect).toHaveBeenCalledWith(ROUTES.accountConflict);
    await expect(apiUser()).rejects.toMatchObject({
      status: 409,
      code: "email_conflict",
      message: EMAIL_CONFLICT_MESSAGE,
    });

    const logged = errorSpy.mock.calls.map((call) => call.map(String).join(" ")).join("\n");
    expect(errorSpy).toHaveBeenCalledWith("user_email_conflict", "email_owned_by_other_clerk");
    expect(logged).not.toContain("@");
    expect(logged).not.toContain(email);
    expect(logged).not.toContain("User row missing after insert.");
    expect(rows.get("user_existing")).toEqual(existing);
    expect(rows.has(clerkId)).toBe(false);
    expect(mocks.reclaim).toHaveBeenCalledWith(email, clerkId);
    errorSpy.mockRestore();
  });

  it("signs up again when the email's old row had its Clerk account deleted elsewhere", async () => {
    const orphan = userRow({ id: "00000000-0000-4000-8000-000000000003", clerkId: "user_deleted", email });
    rows.set(orphan.clerkId, orphan);
    const fresh = userRow({ clerkId, email });
    let attempts = 0;
    mocks.insert.mockImplementation(async (values: { clerkId: string }) => {
      attempts += 1;
      if (rows.has("user_deleted")) throw uniqueViolation("users_email_unique");
      rows.set(values.clerkId, fresh);
      return [{ id: fresh.id }];
    });
    mocks.reclaim.mockImplementation(async () => {
      rows.delete("user_deleted");
      return true;
    });

    await expect(resolveUser()).resolves.toEqual({ status: "ok", user: fresh });
    expect(mocks.reclaim).toHaveBeenCalledTimes(1);
    expect(attempts).toBe(2);
  });

  it("tries to reclaim only once, then shows the conflict", async () => {
    const errorSpy = vi.spyOn(console, "error").mockImplementation(() => {});
    rows.set("user_existing", userRow({ id: "00000000-0000-4000-8000-000000000004", clerkId: "user_existing", email }));
    mocks.insert.mockRejectedValue(uniqueViolation("users_email_unique"));
    mocks.reclaim.mockResolvedValue(true); // claims success but the row is still there

    await expect(resolveUser()).resolves.toEqual({ status: "email_conflict" });
    expect(mocks.reclaim).toHaveBeenCalledTimes(1);
    errorSpy.mockRestore();
  });

  it("returns email_conflict when the email conflict is ignored", async () => {
    const errorSpy = vi.spyOn(console, "error").mockImplementation(() => {});
    const existing = userRow({
      id: "00000000-0000-4000-8000-000000000002",
      clerkId: "user_existing",
      email,
    });
    rows.set(existing.clerkId, existing);
    mocks.insert.mockResolvedValue(undefined);

    await expect(resolveUser()).resolves.toEqual({ status: "email_conflict" });
    await expect(apiUser()).rejects.toMatchObject({ status: 409, code: "email_conflict" });
    const rejection = await apiUser().then(
      () => {
        throw new Error("expected apiUser to reject");
      },
      (caught: unknown) => caught,
    );
    expect(rejection).toBeInstanceOf(Error);
    expect((rejection as Error).message).toBe(EMAIL_CONFLICT_MESSAGE);
    expect((rejection as Error).message).not.toContain("@");
    expect(errorSpy).toHaveBeenCalledWith("user_email_conflict", "email_owned_by_other_clerk");
    expect(rows.get("user_existing")).toEqual(existing);
    expect(rows.has(clerkId)).toBe(false);
    errorSpy.mockRestore();
  });

  it("reports a Clerk auth failure and still throws", async () => {
    const errorSpy = vi.spyOn(console, "error").mockImplementation(() => {});
    const failure = new Error("Clerk: Missing secretKey.");
    mocks.auth.mockRejectedValue(failure);

    await expect(apiUser()).rejects.toBe(failure);
    expect(errorSpy).toHaveBeenCalledWith("clerk_auth_failed", "missing_secret_key");
    expect(mocks.getUser).not.toHaveBeenCalled();
    expect(mocks.insert).not.toHaveBeenCalled();
    errorSpy.mockRestore();
  });

  it("reports one Clerk failure when the same request resolves twice", async () => {
    const errorSpy = vi.spyOn(console, "error").mockImplementation(() => {});
    mocks.requestId.current = "req-duplicate";
    mocks.getUser
      .mockRejectedValueOnce(new Error("Clerk: network down"))
      .mockRejectedValueOnce(new Error("Clerk: network down again"));

    await expect(resolveUser()).rejects.toThrow("Clerk: network down");
    await expect(resolveUser()).rejects.toThrow("Clerk: network down again");

    expect(errorSpy).toHaveBeenCalledTimes(1);
    expect(errorSpy).toHaveBeenCalledWith("clerk_auth_failed", "clerk_error");
    errorSpy.mockRestore();
  });

  it("does not report a prerender fetch that Clerk relabeled unexpected_error", async () => {
    const errorSpy = vi.spyOn(console, "error").mockImplementation(() => {});
    const failure = new ClerkAPIResponseError("fetch failed", {
      status: 500,
      data: [
        {
          code: "unexpected_error",
          message: "During prerendering, fetch() rejects when the prerender is complete.",
        },
      ],
    });
    mocks.getUser.mockRejectedValue(failure);

    await expect(resolveUser()).rejects.toBe(failure);
    expect(errorSpy).not.toHaveBeenCalled();
    expect(mocks.insert).not.toHaveBeenCalled();
    errorSpy.mockRestore();
  });

  it("labels a failed users query as a database failure, not a Clerk failure", async () => {
    const errorSpy = vi.spyOn(console, "error").mockImplementation(() => {});
    const neon = new NeonDbError('column "major_source" does not exist');
    neon.code = "42703";
    const failure = new DrizzleQueryError('select "id" from "users" where "clerk_id" = $1', [clerkId], neon);
    mocks.selectLimit.mockRejectedValue(failure);

    await expect(resolveUser()).rejects.toBe(failure);
    expect(errorSpy).toHaveBeenCalledWith("user_lookup_failed", "pg_42703");
    expect(errorSpy).not.toHaveBeenCalledWith("clerk_auth_failed", expect.anything());
    errorSpy.mockRestore();
  });

  it("does not report a render that Next.js cancelled during a users query", async () => {
    const errorSpy = vi.spyOn(console, "error").mockImplementation(() => {});
    const hanging = new Error("During prerendering, fetch() rejects when the prerender is complete.");
    Object.assign(hanging, { digest: "HANGING_PROMISE_REJECTION" });
    const neon = new NeonDbError(`Error connecting to database: ${hanging}`);
    neon.sourceError = hanging;
    const failure = new DrizzleQueryError('select "id" from "users"', [clerkId], neon);
    mocks.selectLimit.mockRejectedValue(failure);

    await expect(resolveUser()).rejects.toBe(failure);
    // The wrapped Next.js error reaches unstable_rethrow, so Next.js can handle it.
    expect(vi.mocked(unstable_rethrow)).toHaveBeenCalledWith(hanging);
    expect(errorSpy).not.toHaveBeenCalled();
    errorSpy.mockRestore();
  });

  it("classifies failures by where they came from", () => {
    expect(classifyResolveFailure(new Error("Clerk: Missing secretKey."))).toEqual({
      code: "clerk_auth_failed",
      detail: "missing_secret_key",
    });
    expect(classifyResolveFailure(new TypeError("socket hang up"))).toEqual({
      code: "user_resolve_failed",
      detail: "TypeError",
    });
  });

  it("rethrows errors that are not unique violations", async () => {
    const failure = new Error("connection refused");
    mocks.insert.mockRejectedValue(failure);

    await expect(apiUser()).rejects.toBe(failure);
    expect(mocks.selectLimit).toHaveBeenCalledOnce();
  });

  it("creates a user for a .edu address outside the extra allowlist", async () => {
    const purdue = "student@purdue.edu";
    const row = userRow({ clerkId, email: purdue });
    signIn(clerkId, "Student@Purdue.EDU");
    mocks.insert.mockImplementation(async (values: { clerkId: string; email: string }) => {
      expect(values.email).toBe(purdue);
      rows.set(values.clerkId, row);
    });

    await expect(apiUser()).resolves.toEqual(row);
  });

  it("does not insert a row when .edu is not the domain suffix", async () => {
    signIn(clerkId, "person@x.edu.evil.com");
    await expect(apiUser()).rejects.toMatchObject({ status: 403, code: "not_eligible" });
    expect(mocks.insert).not.toHaveBeenCalled();
  });

  it("does not insert a row for a signed-out or non-university session", async () => {
    mocks.auth.mockResolvedValue({ userId: null });
    await expect(apiUser()).rejects.toMatchObject({ status: 401, code: "unauthorized" });
    expect(mocks.getUser).not.toHaveBeenCalled();

    signIn(clerkId, "person@gmail.com");
    await expect(apiUser()).rejects.toMatchObject({ status: 403, code: "not_eligible" });
    expect(mocks.insert).not.toHaveBeenCalled();
  });

  it("refuses first sign-in when the primary email is unverified", async () => {
    const errorSpy = vi.spyOn(console, "error").mockImplementation(() => {});
    signIn(clerkId, "Student@mail.uc.edu", { status: "unverified" });

    await expect(resolveUser()).resolves.toEqual({ status: "email_unverified" });
    await expect(requireUser()).rejects.toThrow(`NEXT_REDIRECT:${ROUTES.verifyEmail}`);
    expect(mocks.redirect).toHaveBeenCalledWith(ROUTES.verifyEmail);
    await expect(apiUser()).rejects.toMatchObject({ status: 403, code: "email_unverified" });

    expect(mocks.insert).not.toHaveBeenCalled();
    expect(rows.has(clerkId)).toBe(false);
    // resolveUser, requireUser and apiUser share this request id, so one report.
    expect(errorSpy.mock.calls).toEqual([["email_unverified", "unverified"]]);

    mocks.requestId.current = "req-unverified-other";
    await expect(resolveUser()).resolves.toEqual({ status: "email_unverified" });
    expect(errorSpy.mock.calls).toEqual([
      ["email_unverified", "unverified"],
      ["email_unverified", "unverified"],
    ]);
    errorSpy.mockRestore();
  });

  it("refuses first sign-in when verification is missing (null)", async () => {
    const errorSpy = vi.spyOn(console, "error").mockImplementation(() => {});
    signIn(clerkId, "Student@mail.uc.edu", null);

    await expect(resolveUser()).resolves.toEqual({ status: "email_unverified" });
    await expect(requireUser()).rejects.toThrow(`NEXT_REDIRECT:${ROUTES.verifyEmail}`);
    expect(mocks.redirect).toHaveBeenCalledWith(ROUTES.verifyEmail);
    await expect(apiUser()).rejects.toMatchObject({ status: 403, code: "email_unverified" });

    expect(mocks.insert).not.toHaveBeenCalled();
    expect(rows.has(clerkId)).toBe(false);
    expect(errorSpy.mock.calls).toEqual([["email_unverified", "unverified"]]);
    errorSpy.mockRestore();
  });

  it("refuses expired, failed and transferable verification statuses", async () => {
    const errorSpy = vi.spyOn(console, "error").mockImplementation(() => {});
    for (const status of ["expired", "failed", "transferable"] as const) {
      errorSpy.mockClear();
      mocks.insert.mockClear();
      mocks.redirect.mockClear();
      mocks.requestId.current = `req-${status}`;
      signIn(clerkId, "Student@mail.uc.edu", { status });

      await expect(resolveUser()).resolves.toEqual({ status: "email_unverified" });
      await expect(requireUser()).rejects.toThrow(`NEXT_REDIRECT:${ROUTES.verifyEmail}`);
      expect(mocks.redirect).toHaveBeenCalledWith(ROUTES.verifyEmail);
      await expect(apiUser()).rejects.toMatchObject({ status: 403, code: "email_unverified" });

      expect(mocks.insert).not.toHaveBeenCalled();
      expect(rows.has(clerkId)).toBe(false);
      expect(errorSpy.mock.calls).toEqual([["email_unverified", "unverified"]]);
      expect(JSON.stringify(errorSpy.mock.calls)).not.toContain(status);
    }
    errorSpy.mockRestore();
  });

  it("refuses when there is no primary email", async () => {
    const errorSpy = vi.spyOn(console, "error").mockImplementation(() => {});
    mocks.auth.mockResolvedValue({ userId: clerkId });
    mocks.getUser.mockResolvedValue({ id: clerkId, primaryEmailAddress: null });

    await expect(resolveUser()).resolves.toEqual({ status: "email_unverified" });
    await expect(requireUser()).rejects.toThrow(`NEXT_REDIRECT:${ROUTES.verifyEmail}`);
    expect(mocks.redirect).toHaveBeenCalledWith(ROUTES.verifyEmail);
    await expect(apiUser()).rejects.toMatchObject({ status: 403, code: "email_unverified" });

    expect(mocks.insert).not.toHaveBeenCalled();
    expect(rows.has(clerkId)).toBe(false);
    expect(errorSpy.mock.calls).toEqual([["email_unverified", "no_primary"]]);
    expect(JSON.stringify(errorSpy.mock.calls)).not.toContain("@");
    errorSpy.mockRestore();
  });

  it("does not reclaim an orphaned email for an unverified account", async () => {
    const errorSpy = vi.spyOn(console, "error").mockImplementation(() => {});
    const orphan = userRow({
      id: "00000000-0000-4000-8000-000000000005",
      clerkId: "user_deleted",
      email,
    });
    rows.set(orphan.clerkId, orphan);
    signIn(clerkId, "Student@mail.uc.edu", { status: "unverified" });
    mocks.insert.mockRejectedValue(uniqueViolation("users_email_unique"));

    await expect(resolveUser()).resolves.toEqual({ status: "email_unverified" });
    expect(mocks.reclaim).not.toHaveBeenCalled();
    expect(mocks.insert).not.toHaveBeenCalled();
    expect(rows.get("user_deleted")).toEqual(orphan);
    expect(rows.has(clerkId)).toBe(false);
    errorSpy.mockRestore();
  });

  it("reports email_unverified without the email", async () => {
    const errorSpy = vi.spyOn(console, "error").mockImplementation(() => {});
    const address = "Student@mail.uc.edu";
    signIn(clerkId, address, { status: "unverified" });

    await expect(apiUser()).rejects.toMatchObject({ status: 403, code: "email_unverified" });

    expect(errorSpy.mock.calls).toEqual([["email_unverified", "unverified"]]);
    const sent = JSON.stringify(errorSpy.mock.calls);
    expect(sent).toContain("email_unverified");
    expect(sent).not.toContain(address);
    expect(sent).not.toContain(address.toLowerCase());
    expect(sent).not.toContain("@");
    errorSpy.mockRestore();
  });

  it("allows first sign-in with a verified .edu email", async () => {
    const errorSpy = vi.spyOn(console, "error").mockImplementation(() => {});
    const row = userRow({ clerkId, email });
    signIn(clerkId, "Student@mail.uc.edu", { status: "verified" });
    mocks.insert.mockImplementation(async (values: { clerkId: string; email: string; school?: string }) => {
      expect(values.email).toBe(email);
      expect(values.school).toBe("mail.uc.edu");
      rows.set(values.clerkId, row);
    });

    await expect(apiUser()).resolves.toEqual(row);
    expect(mocks.insert).toHaveBeenCalled();
    expect(mocks.reclaim).not.toHaveBeenCalled();
    expect(errorSpy).not.toHaveBeenCalled();
    errorSpy.mockRestore();
  });

  it("reports an unverified email once per request", async () => {
    const errorSpy = vi.spyOn(console, "error").mockImplementation(() => {});
    signIn(clerkId, "Student@mail.uc.edu", { status: "unverified" });
    mocks.requestId.current = "req-unverified-once";

    await resolveUser();
    await resolveUser();
    await resolveUser();
    expect(errorSpy.mock.calls).toEqual([["email_unverified", "unverified"]]);

    mocks.requestId.current = "req-unverified-next";
    await resolveUser();
    expect(errorSpy.mock.calls).toEqual([
      ["email_unverified", "unverified"],
      ["email_unverified", "unverified"],
    ]);

    mocks.requestId.current = "";
    await resolveUser();
    await resolveUser();
    expect(errorSpy.mock.calls).toEqual([
      ["email_unverified", "unverified"],
      ["email_unverified", "unverified"],
      ["email_unverified", "unverified"],
      ["email_unverified", "unverified"],
    ]);
    expect(JSON.stringify(errorSpy.mock.calls)).not.toContain("@");
    expect(mocks.insert).not.toHaveBeenCalled();
    errorSpy.mockRestore();
  });

  it("refuses an unverified primary with email_unverified, not not_eligible", async () => {
    const errorSpy = vi.spyOn(console, "error").mockImplementation(() => {});
    signIn(clerkId, "Student@mail.uc.edu", { status: "unverified" });

    await expect(resolveUser()).resolves.toEqual({ status: "email_unverified" });
    await expect(resolveUser()).resolves.not.toEqual({ status: "not_eligible" });
    await expect(requireUser()).rejects.toThrow(`NEXT_REDIRECT:${ROUTES.verifyEmail}`);
    expect(mocks.redirect).toHaveBeenCalledWith(ROUTES.verifyEmail);
    expect(mocks.redirect).not.toHaveBeenCalledWith(ROUTES.notEligible);
    await expect(apiUser()).rejects.toMatchObject({
      status: 403,
      code: "email_unverified",
      message: "Verify your university email, then sign in again.",
    });
    expect(mocks.insert).not.toHaveBeenCalled();
    expect(rows.has(clerkId)).toBe(false);
    expect(errorSpy.mock.calls).toEqual([["email_unverified", "unverified"]]);
    errorSpy.mockRestore();
  });

  it("refuses a missing primary with email_unverified", async () => {
    const errorSpy = vi.spyOn(console, "error").mockImplementation(() => {});
    mocks.auth.mockResolvedValue({ userId: clerkId });
    mocks.getUser.mockResolvedValue({ id: clerkId, primaryEmailAddress: null });

    await expect(resolveUser()).resolves.toEqual({ status: "email_unverified" });
    await expect(requireUser()).rejects.toThrow(`NEXT_REDIRECT:${ROUTES.verifyEmail}`);
    expect(mocks.redirect).toHaveBeenCalledWith(ROUTES.verifyEmail);
    await expect(apiUser()).rejects.toMatchObject({
      status: 403,
      code: "email_unverified",
      message: "Verify your university email, then sign in again.",
    });
    expect(mocks.insert).not.toHaveBeenCalled();
    expect(rows.has(clerkId)).toBe(false);
    expect(errorSpy.mock.calls).toEqual([["email_unverified", "no_primary"]]);
    expect(JSON.stringify(errorSpy.mock.calls)).not.toContain("@");
    errorSpy.mockRestore();
  });

  it("a verified non-.edu email is still not_eligible", async () => {
    const errorSpy = vi.spyOn(console, "error").mockImplementation(() => {});
    signIn(clerkId, "person@gmail.com", { status: "verified" });

    await expect(resolveUser()).resolves.toEqual({ status: "not_eligible" });
    await expect(requireUser()).rejects.toThrow(`NEXT_REDIRECT:${ROUTES.notEligible}`);
    expect(mocks.redirect).toHaveBeenCalledWith(ROUTES.notEligible);
    await expect(apiUser()).rejects.toMatchObject({
      status: 403,
      code: "not_eligible",
      message: "Sign in with a university email that ends in .edu.",
    });
    expect(mocks.insert).not.toHaveBeenCalled();
    expect(mocks.getUser).toHaveBeenCalled();
    expect(errorSpy).not.toHaveBeenCalled();
    errorSpy.mockRestore();
  });
});
