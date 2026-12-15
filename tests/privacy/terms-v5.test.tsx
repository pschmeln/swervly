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

const mocks = vi.hoisted(() => ({ user: { current: null as unknown }, liveGrant: { current: false } }));

vi.mock("next/navigation", () => ({
  redirect: (url: string): never => {
    throw new Error(`NEXT_REDIRECT:${url}`);
  },
  useRouter: () => ({ push: () => undefined, replace: () => undefined, refresh: () => undefined }),
}));
vi.mock("@clerk/nextjs", () => ({ useClerk: () => ({ signOut: async () => undefined }) }));
vi.mock("@/lib/auth", () => ({ requireUser: async () => mocks.user.current }));
vi.mock("@/features/advisors/access", () => ({ hasLiveAdvisorGrant: async () => mocks.liveGrant.current }));

const { default: PrivacyUpdatePage } = await import("@/app/privacy-update/page");
const { default: PrivacyPage } = await import("@/app/privacy/page");
const { default: TermsPage } = await import("@/app/terms/page");
const { POLICY_CHANGES } = await import("@/features/privacy/agree");
const { needsPolicyAgreement, PRIVACY_POLICY_VERSION } = await import("@/features/privacy/policy-version");
const { ADVISOR_ACCESS_LINE, TERMS_CONSENT_LABEL } = await import("@/features/privacy/terms-copy");
const { AdvisorSharing, NO_VIEWS } = await import("@/features/advisors/components/advisor-sharing");
const { ADVISOR_SCOPE } = await import("@/features/advisors/consent");
const { AdvisorRequestForm } = await import("@/features/advisors/components/advisor-request-form");
const { ADVISOR_VISIBILITY_NOTICE } = await import("@/features/advisors/notice");
const { ReviewForm } = await import("@/features/review/components/review-form");
const { DATA_USE_CONSENT_LABEL, OnboardingFlow } = await import("@/features/profile/components/onboarding-flow");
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

/** Drops // and /* *\/ comments, so an apiUser() mentioned in a comment doesn't count. */
function stripComments(source: string): string {
  return source.replace(/\/\*[\s\S]*?\*\//g, "").replace(/(^|[^:"'`])\/\/.*$/gm, "$1");
}

/** Each exported HTTP handler in a route file, with the code that belongs to it. */
function handlers(source: string): { method: string; body: string }[] {
  const code = stripComments(source);
  const starts = [...code.matchAll(/export\s+(?:const|async\s+function|function)\s+(GET|POST|PUT|PATCH|DELETE)\b/g)];
  return starts.map((match, index) => ({
    method: match[1]!,
    body: code.slice(match.index, index + 1 < starts.length ? starts[index + 1]!.index : code.length),
  }));
}
const AUTH_CALL = /\bawait\s+api(Onboarded)?User\(/;
const unauthenticated = (source: string) => handlers(source).filter((handler) => !AUTH_CALL.test(handler.body)).map((handler) => handler.method);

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
    // Public pages, sign-in, and pages reached with no users row or before agreeing. Anything new here must be gated.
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
        "src/app/verify-email/page.tsx",
      ].sort(),
    );
  });

  it("gates every API handler through apiUser, and only agree, /api/me, export, delete and stop-sharing let v4 through", () => {
    const routes = files(path.join(root, "src/app/api"), "route.ts");
    expect(routes.length).toBeGreaterThan(20);
    for (const file of routes) {
      const source = readFileSync(file, "utf8");
      expect(handlers(source).length, rel(file)).toBeGreaterThan(0);
      expect(unauthenticated(source), rel(file)).toEqual([]);
    }
    const exempt = routes.filter((file) => stripComments(readFileSync(file, "utf8")).includes("allowOutdatedPolicy")).map(rel).sort();
    expect(exempt).toEqual(
      [
        "src/app/api/account/export/route.ts",
        "src/app/api/account/route.ts",
        "src/app/api/advisors/stop-sharing/route.ts",
        "src/app/api/me/route.ts",
        "src/app/api/privacy/agree/route.ts",
      ].sort(),
    );
  });

  it("the route check catches the two regressions from the Grok review", () => {
    // apiUser() only in a comment.
    expect(unauthenticated(`// const user = await apiUser();\nexport const POST = handle(async () => ok({}));`)).toEqual(["POST"]);
    expect(unauthenticated(`/* await apiUser() */\nexport const GET = handle(async () => ok({}));`)).toEqual(["GET"]);
    // One handler of several without auth.
    const twoHandlers = `export const GET = handle(async () => { const user = await apiUser(); return ok(user); });
export const POST = handle(async (req) => ok(await save(req)));`;
    expect(unauthenticated(twoHandlers)).toEqual(["POST"]);
    expect(unauthenticated(`export async function DELETE() { const user = await apiOnboardedUser(); return ok(user); }`)).toEqual([]);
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

  it("offers 'Stop sharing with advisors' only while the student has a live grant from the old opt-in", async () => {
    mocks.liveGrant.current = false;
    expect(await renderAgreeScreen()).not.toContain("Stop sharing with advisors");
    mocks.liveGrant.current = true;
    const html = await renderAgreeScreen();
    expect(html).toContain("Stop sharing with advisors");
    expect(new Set(hrefs(html))).toEqual(new Set(["/privacy", "/terms", "mailto:support@swervly.com", "/api/account/export"]));
    mocks.liveGrant.current = false;
  });

  it("says the download is a copy of the account data, not everything", async () => {
    const html = await renderAgreeScreen();
    expect(html).toContain("download a copy of your");
    expect(html).not.toContain("everything Swervly");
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

  it("puts features that aren't built yet in the future: AI projects, personalization, the threshold, the assistant", () => {
    const { privacy, terms, changes } = surfaces();
    for (const [name, html] of Object.entries({ privacy, terms, changes, signUpLabel: DATA_USE_CONSENT_LABEL })) {
      expect(html, name).toMatch(/when (it is|they are|those features are) available/i);
      expect(html, name).not.toMatch(/Swervly uses your personality/);
      expect(html, name).not.toMatch(/Anonymous co-op feedback(<\/strong>)? reaches/);
      expect(html, name).not.toMatch(/Some features use AI models, through OpenRouter/);
    }
    expect(privacy).toContain("Swervly will use your");
    expect(privacy).toContain("advisors will be able to ask");
    // Sign-up: project-helper chats, personalization and AI are all future.
    // Check-ins are not stored today; weekly check-ins are listed only once that feature exists.
    const availableAt = DATA_USE_CONSENT_LABEL.indexOf("When those features are available");
    const storedToday = DATA_USE_CONSENT_LABEL.slice(0, availableAt);
    const whenAvailable = DATA_USE_CONSENT_LABEL.slice(availableAt);
    expect(storedToday).not.toMatch(/check-ins/);
    expect(whenAvailable).toContain("my weekly check-ins");
    expect(DATA_USE_CONSENT_LABEL).toContain("my project-helper chats will be stored too");
    expect(DATA_USE_CONSENT_LABEL).toContain("Swervly will use my quiz results and skill ratings to personalize my projects");
    expect(DATA_USE_CONSENT_LABEL).toContain("features that use AI will send");
    expect(DATA_USE_CONSENT_LABEL).not.toMatch(/project-helper chats are stored|AI send what/);
  });

  it("names error monitoring and analytics providers and what they receive", () => {
    const { privacy } = surfaces();
    expect(privacy).toContain("Sentry, for error monitoring");
    expect(privacy).toContain("PostHog, for");
    expect(privacy).toContain("internal account number");
    expect(privacy).toContain("is designed not to send either of them");
    expect(privacy).toContain("Deleting your account doesn&#x27;t remove error reports or analytics events already sent to Sentry or PostHog");
  });

  it("tells someone who declines that they can still leave from the update screen", () => {
    expect(surfaces().terms).toContain("or on the update screen");
  });

  it("the advisor request form asks to agree to both documents", () => {
    const html = renderToStaticMarkup(<AdvisorRequestForm schoolName="University of Cincinnati" needsPrivacy />);
    expect(html).toContain(TERMS_CONSENT_LABEL);
    expect(html).toContain('href="/privacy"');
    expect(html).toContain('href="/terms"');
    expect(html).not.toContain("who share their details");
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

  it("the co-op review form shows the advisor notice, in 'may be given access' wording", () => {
    expect(ADVISOR_VISIBILITY_NOTICE).toBe("Your co-op advisor may be given access to this.");
    expect(renderToStaticMarkup(<ReviewForm mode="create" />)).toContain(ADVISOR_VISIBILITY_NOTICE);
  });
});
