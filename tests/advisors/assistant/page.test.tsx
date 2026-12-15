import { renderToStaticMarkup } from "react-dom/server";
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { User } from "@/db/schema";
import { ASSISTANT_UNAVAILABLE } from "@/features/advisors/assistant/copy";

const user = {
  id: "00000000-0000-4000-8000-0000000000ad",
  email: "advisor@uc.edu",
  school: "uc.edu",
} as User;

const dbState = vi.hoisted(() => ({ mode: "missing" as "missing" | "other" | "column" }));

function throwForMode(): never {
  if (dbState.mode === "other") {
    const error = new Error('relation "users" does not exist');
    (error as { code?: string }).code = "42P01";
    throw error;
  }
  if (dbState.mode === "column") {
    const error = new Error('column "content" of relation "advisor_chat_messages" does not exist');
    (error as { code?: string }).code = "42703";
    throw error;
  }
  const cause = new Error('relation "advisor_chat_messages" does not exist');
  (cause as { code?: string }).code = "42P01";
  const error = new Error("Failed query");
  (error as { cause?: unknown }).cause = cause;
  throw error;
}

vi.mock("server-only", () => ({}));
vi.mock("next/navigation", () => ({
  notFound: (): never => {
    throw new Error("NEXT_NOT_FOUND");
  },
}));
vi.mock("@/features/advisors/page-gate", () => ({
  requireAdvisorPageUser: async () => user,
}));
vi.mock("@/features/advisors/server", () => ({
  requireApprovedAdvisor: async () => ({
    userId: user.id,
    displayName: "Pat Lee",
    school: { id: "00000000-0000-4000-8000-0000000000c1", name: "University of Cincinnati" },
    fullAccess: true,
  }),
}));
vi.mock("@/db", () => ({
  db: {
    select: () => ({
      from: () => ({
        where: () => ({
          orderBy: () => ({
            limit: async () => throwForMode(),
          }),
        }),
      }),
    }),
  },
}));

const { default: AdvisorAssistantPage } = await import("@/app/(app)/advisors/assistant/page");
const { isMissingAdvisorChatTable } = await import("@/features/advisors/assistant/store");

beforeEach(() => {
  dbState.mode = "missing";
});

describe("advisor assistant page", () => {
  it("shows that the assistant is not available yet when the table is missing, and does not throw", async () => {
    const html = renderToStaticMarkup(await AdvisorAssistantPage());
    expect(html).toContain(ASSISTANT_UNAVAILABLE);
  });

  it("still fails when a different table or a column is missing", async () => {
    dbState.mode = "other";
    await expect(AdvisorAssistantPage()).rejects.toThrow('relation "users" does not exist');
    dbState.mode = "column";
    await expect(AdvisorAssistantPage()).rejects.toThrow('column "content"');
  });
});

describe("isMissingAdvisorChatTable", () => {
  it("recognizes only a missing advisor_chat_messages table", () => {
    const cause = Object.assign(new Error('relation "advisor_chat_messages" does not exist'), { code: "42P01" });
    const wrapped = new Error("Failed query");
    wrapped.cause = cause;
    expect(isMissingAdvisorChatTable(wrapped)).toBe(true);
    expect(isMissingAdvisorChatTable(Object.assign(new Error('relation "users" does not exist'), { code: "42P01" }))).toBe(false);
    expect(
      isMissingAdvisorChatTable(
        Object.assign(new Error('column "content" of relation "advisor_chat_messages" does not exist'), { code: "42703" }),
      ),
    ).toBe(false);
  });
});
