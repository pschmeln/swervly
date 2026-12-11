import type { ReactNode } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";
import VerifyEmailPage, { VERIFY_EMAIL_COPY, VERIFY_EMAIL_HEADING } from "@/app/verify-email/page";

vi.mock("@clerk/nextjs", () => ({
  SignOutButton: ({ children }: { children: ReactNode }) => (
    <div data-sign-out="true">{children}</div>
  ),
}));

describe("verify email page", () => {
  it("tells the student to finish verification and does not show an email", () => {
    const html = renderToStaticMarkup(<VerifyEmailPage />);
    const text = html.replace(/<[^>]+>/g, " ").replace(/\s+/g, " ");

    expect(text).toContain(VERIFY_EMAIL_HEADING);
    expect(text).toContain(VERIFY_EMAIL_COPY);
    expect(html).toContain('data-sign-out="true"');
    expect(html).toContain("Sign out");
    expect(html).toContain("min-h-12");
    expect(html).not.toMatch(/@/);
    expect(text.toLowerCase()).not.toContain("mail.uc.edu");
    expect(text.toLowerCase()).not.toContain(".edu");
  });
});
