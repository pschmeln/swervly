import { readdirSync, readFileSync, statSync } from "node:fs";
import path from "node:path";
import type { ReactElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { User } from "@/db/schema";

/**
 * Privacy version 5 (P3): required acceptance on every signed-in page, the decline path (export and
 * delete only), and copy that stays true before full advisor access (P5) and the lawyer's review.
 */

const mocks = vi.hoisted(() => ({ user: { current: null as unknown } }));

vi.mock("next/navigation", () => ({
  redirect: (url: string): never => {
    throw new Error(`NEXT_REDIRECT:${url}`);
  },
  useRouter: () => ({ push: () => undefined, replace: () => undefined, refresh: () => undefined }),
}));
vi.mock("@clerk/nextjs", () => ({ useClerk: () => ({ signOut: async () => undefined }) }));
vi.mock("@/lib/auth", () => ({ requireUser: async () => mocks.user.current }));

const { default: PrivacyUpdatePage } = await import("@/app/privacy-update/page");
const { default: PrivacyPage } = await import("@/app/privacy/page");
const { default: TermsPage } = await import("@/app/terms/page");
const { POLICY_CHANGES } = await import("@/features/privacy/agree");
const { needsPolicyAgreement, PRIVACY_POLICY_VERSION } = await import("@/features/privacy/policy-version");
const { ADVISOR_ACCESS_LINE, TERMS_CONSENT_LABEL } = await import("@/features/privacy/terms-copy");
const { AdvisorSharing, NO_VIEWS } = await import("@/features/advisors/components/advisor-sharing");
const { ADVISOR_SCOPE } = await import("@/features/advisors/consent");
const { ADVISOR_VISIBILITY_NOTICE } = await import("@/features/advisors/notice");
const { ReviewForm } = await import("@/features/review/components/review-form");
const { OnboardingFlow } = await import("@/features/profile/components/onboarding-flow");
const { EMPTY_LOCATION } = await import("@/features/location/components/location-fields");
const { isPublicPath } = await import("@/proxy");

const root = process.cwd();
const agreedAt = new Date("2026-11-22T00:00:00.000Z");
const v4Student = { id: "00000000-0000-4000-8000-0000000000a4", consentPrivacyAt: agreedAt, privacyPolicyVersion: 4, onboardedAt: agreedAt } as User;

function files(dir: string, name: string): string[] {
  return readdirSync(dir).flatMap((entry) => {
    const full = path.join(dir, entry);
    if (statSync(full).isDirectory()) return files(full, name);
    return entry === name ? [full] : [];
  });
}
const rel = (file: string) => path.relative(root, file).split(path.sep).join("/");

/** Renders <Suspense><AsyncPage /></Suspense> by awaiting the async child first. */
async function renderAgreeScreen(): Promise<string> {
  const shell = PrivacyUpdatePage() as ReactElement<{ children: ReactElement }>;
  const inner = shell.props.children;
  const tree = await (inner.type as () => Promise<ReactElement>)();
  return renderToStaticMarkup(tree);
}

const hrefs = (html: string) => [...html.matchAll(/href="([^"]*)"/g)].map((match) => match[1]!);

describe("required acceptance (L5)", () => {
  beforeEach(() => {
    mocks.user.current = v4Student;
  });

  it("asks v4 students to agree again, and not students who are on v5 or never agreed", () => {
    expect(PRIVACY_POLICY_VERSION).toBe(5);
    expect(needsPolicyAgreement({ consentPrivacyAt: agreedAt, privacyPolicyVersion: 4 })).toBe(true);
    expect(needsPolicyAgreement({ consentPrivacyAt: agreedAt, privacyPolicyVersion: 5 })).toBe(false);
    expect(needsPolicyAgreement({ consentPrivacyAt: null, privacyPolicyVersion: null })).toBe(false);
  });

  it("gates every signed-in page: all of them sit under the (app) layout, which redirects to the agree screen", () => {
    const layout = readFileSync(path.join(root, "src/app/(app)/layout.tsx"), "utf8");
    expect(layout).toContain("if (needsPolicyAgreement(user)) redirect(ROUTES.privacyUpdate)");
    const outside = files(path.join(root, "src/app"), "page.tsx").map(rel).filter((file) => !file.startsWith("src/app/(app)/"));
    // Public pages, sign-in, and the pages a v4 student must still reach. Anything new here must be gated.
    expect(outside.sort()).toEqual(
      [
        "src/app/account-conflict/page.tsx",
        "src/app/not-eligible/page.tsx",
        "src/app/page.tsx",
        "src/app/privacy-update/page.tsx",
        "src/app/privacy/page.tsx",
        "src/app/sign-in/[[...sign-in]]/page.tsx",
        "src/app/sign-up/[[...sign-up]]/page.tsx",
        "src/app/terms/page.tsx",
      ].sort(),
    );
  });

  it("gates every API route through apiUser, and only agree, /api/me, export and delete let v4 through", () => {
    const routes = files(path.join(root, "src/app/api"), "route.ts");
    expect(routes.length).toBeGreaterThan(20);
    for (const file of routes) expect(readFileSync(file, "utf8"), rel(file)).toMatch(/\bapi(Onboarded)?User\(/);
    const exempt = routes.filter((file) => readFileSync(file, "utf8").includes("allowOutdatedPolicy")).map(rel).sort();
    expect(exempt).toEqual(
      ["src/app/api/account/export/route.ts", "src/app/api/account/route.ts", "src/app/api/me/route.ts", "src/app/api/privacy/agree/route.ts"].sort(),
    );
  });

  it("the agree screen offers only agreeing, the two documents, download and delete", async () => {
    const html = await renderAgreeScreen();
    expect(html).toContain("I agree, continue");
    expect(html).toContain("Download my data");
    expect(html).toContain("Delete my account");
    expect(html).toContain("Type DELETE to confirm");
    for (const line of POLICY_CHANGES[5]!) expect(html).toContain(line.replace(/'/g, "&#x27;"));
    // No way into the app without agreeing.
    expect(new Set(hrefs(html))).toEqual(new Set(["/privacy", "/terms", "mailto:support@swervly.com", "/api/account/export"]));
  });

  it("sends a student who already agreed to v5 Home", async () => {
    mocks.user.current = { ...v4Student, privacyPolicyVersion: 5 };
    await expect(renderAgreeScreen()).rejects.toThrow("NEXT_REDIRECT:/home");
  });

  it("makes /terms public, like /privacy, and keeps the agree screen signed-in", () => {
    expect(isPublicPath("/terms")).toBe(true);
    expect(isPublicPath("/privacy")).toBe(true);
    expect(isPublicPath("/privacy-update")).toBe(false);
  });
});

describe("v5 copy stays true before P5 and the lawyer", () => {
  const surfaces = () => ({
    privacy: renderToStaticMarkup(<PrivacyPage />),
    terms: renderToStaticMarkup(<TermsPage />),
    changes: POLICY_CHANGES[5]!.join(" "),
    signUp: renderToStaticMarkup(
      <OnboardingFlow
        initialStep={1}
        defaults={{
          consentPrivacy: false,
          consentDataUse: false,
          consentShareReviews: false,
          school: "",
          major: { source: "catalog", name: "" },
          exploringMajors: false,
          year: "",
          goal: "",
          goalNotes: "",
          location: EMPTY_LOCATION,
          priorities: [],
          constraintsNotes: "",
        }}
      />,
    ),
    settings: renderToStaticMarkup(
      <AdvisorSharing state={{ school: { id: "s", name: "University of Cincinnati" }, status: "never", advisorNames: [], onRoster: false, log: [] }} />,
    ),
  });

  it("says advisors 'may be given access' everywhere, never that they can see the account now", () => {
    for (const [name, html] of Object.entries(surfaces())) {
      expect(html, name).toContain("may be given access");
      expect(html, name).not.toMatch(/advisors can see (everything|your)/i);
    }
  });

  it("names both exceptions and the AI provider on the privacy page, the terms and the change list", () => {
    const { privacy, terms, changes } = surfaces();
    for (const [name, html] of Object.entries({ privacy, terms, changes })) {
      expect(html, name).toMatch(/anonymous co-op feedback/i);
      expect(html, name).toContain("three students");
      expect(html, name).toMatch(/Swervly team/);
      expect(html, name).toContain("OpenRouter");
    }
    expect(privacy).not.toMatch(/does not\s+send your text to an AI model/);
    expect(privacy).toContain('href="/terms"');
  });

  it("sign-up asks to agree to both documents and shows the advisor line", () => {
    const { signUp } = surfaces();
    expect(signUp).toContain(TERMS_CONSENT_LABEL);
    expect(signUp).toContain(ADVISOR_ACCESS_LINE.replace(/'/g, "&#x27;"));
    expect(signUp).toContain('href="/privacy"');
    expect(signUp).toContain('href="/terms"');
  });

  it("Settings shows a one-line notice instead of the toggle, and keeps the view log", () => {
    const html = surfaces().settings;
    expect(html).not.toContain("Stop sharing");
    expect(html).not.toContain("Share my details");
    expect(html).not.toContain("<button");
    expect(html).toContain(NO_VIEWS);
    const withLog = renderToStaticMarkup(
      <AdvisorSharing
        state={{
          school: { id: "s", name: "University of Cincinnati" },
          status: "sharing",
          advisorNames: ["Pat Lee"],
          onRoster: false,
          log: [{ advisorName: "Pat Lee", schoolName: "University of Cincinnati", viewedAt: new Date("2026-11-22T15:00:00Z"), fields: ["profile"] }],
        }}
      />,
    );
    expect(withLog).toContain("Pat Lee · University of Cincinnati");
    expect(withLog).toContain("Saw: Profile basics");
  });

  it("consent.ts scope is every field except the two exceptions", () => {
    expect(ADVISOR_SCOPE).toBe("All fields, except the author of anonymous co-op feedback and service feedback.");
  });

  it("the co-op review form shows the advisor notice", () => {
    expect(renderToStaticMarkup(<ReviewForm mode="create" />)).toContain(ADVISOR_VISIBILITY_NOTICE);
  });
});
