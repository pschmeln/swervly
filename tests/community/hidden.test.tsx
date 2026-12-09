import { readdirSync, readFileSync, statSync } from "node:fs";
import path from "node:path";
import { renderToStaticMarkup } from "react-dom/server";
import { NextRequest, type NextFetchEvent } from "next/server";
import { beforeEach, describe, expect, it, vi } from "vitest";

// Community hidden (P2, L4). These tests use the real COMMUNITY_ENABLED (false); they fail if it is flipped on.

// A drizzle instance that only builds SQL; it records each statement and returns no rows.
const captured: string[] = [];
vi.mock("@/db", async () => {
  const { drizzle } = await import("drizzle-orm/pg-proxy");
  return {
    db: drizzle(async (sql) => {
      captured.push(sql);
      return { rows: [] };
    }),
  };
});

// Signed out: any call to auth means a gate ran too late.
vi.mock("@/lib/auth", () => {
  const signedOut = async () => {
    throw new Error("auth was called: the Community gate must run first");
  };
  return { requireUser: signedOut, requireOnboardedUser: signedOut, apiUser: signedOut, apiOnboardedUser: signedOut };
});

// Clerk as it treats a signed-out visitor on a protected page: a redirect to sign-in.
vi.mock("@clerk/nextjs/server", () => ({
  clerkMiddleware: () => async () => Response.redirect("https://swervly.test/sign-in", 307),
}));

vi.mock("next/navigation", async (importOriginal) => ({
  ...(await importOriginal<typeof import("next/navigation")>()),
  useRouter: () => ({ push() {}, refresh() {} }),
  usePathname: () => "/home",
}));

import CommunityPage from "@/app/(app)/community/page";
import CommunityPostPage from "@/app/(app)/community/posts/[id]/page";
import CareerExplorePage from "@/app/(app)/direction/explore/page";
import { AppNav } from "@/components/app-nav";
import { FromStudentsCard } from "@/features/atlas/components/atlas-sections";
import { discussionLinksForNode, discussionLinksForRole } from "@/features/atlas/context-links";
import { atlasGraph } from "@/features/atlas/graph";
import type { AtlasNodeId } from "@/features/atlas/types";
import { ModerationQueue } from "@/features/community/components/moderation-queue";
import { communityHiddenResponse } from "@/features/community/enabled";
import type { QueueItem } from "@/features/community/moderation";
import { COMMUNITY_ROLE_IDS } from "@/features/community/rules";
import type { CommentView } from "@/features/community/server";
import { aggregateForMajor, type ReviewForAggregate } from "@/features/company/aggregate";
import { PublicMajorSection } from "@/features/company/public-section";
import { noteCommentsFor } from "@/features/company/server";
import { CareerSuggestions } from "@/features/direction/components/career-suggestions";
import { RULES_EVIDENCE_LABEL } from "@/features/direction/rules";
import { archetypeFor } from "@/features/profile/archetype";
import { ArchetypeCard } from "@/features/profile/components/archetype-card";
import { COMMUNITY_ENABLED } from "@/lib/audience";
import type { User } from "@/db/schema";
import proxy from "@/proxy";

const ROOT = path.resolve(__dirname, "../..");
const POST_ID = "00000000-0000-4000-8000-0000000000b1";
const REVIEW_ID = "00000000-0000-4000-8000-0000000000a1";
const COMMUNITY_HREF = /href="\/community/;

beforeEach(() => {
  captured.length = 0;
});

/** The digest Next puts on notFound() and redirect() errors. */
async function digestOf(run: () => unknown): Promise<string> {
  try {
    await run();
  } catch (error) {
    return String((error as { digest?: unknown }).digest ?? (error as Error).message);
  }
  throw new Error("expected the page to throw");
}

function walk(dir: string): string[] {
  return readdirSync(dir).flatMap((name) => {
    const full = path.join(dir, name);
    return statSync(full).isDirectory() ? walk(full) : [full];
  });
}

function rel(file: string): string {
  return path.relative(ROOT, file).split(path.sep).join("/");
}

it("Community is switched off", () => {
  expect(COMMUNITY_ENABLED).toBe(false);
});

describe("every Community route returns 404", () => {
  // Found automatically, so a route added later is covered too.
  const modules = import.meta.glob<Record<string, unknown>>("../../src/app/api/community/**/route.ts");
  const METHODS = ["GET", "POST", "PUT", "PATCH", "DELETE"] as const;

  it("finds every route file on disk", () => {
    const onDisk = walk(path.join(ROOT, "src/app/api/community")).filter((file) => file.endsWith("route.ts"));
    expect(Object.keys(modules)).toHaveLength(onDisk.length);
    expect(onDisk.length).toBeGreaterThanOrEqual(9);
  });

  it("each exported method answers 404 before checking who is signed in", async () => {
    let checked = 0;
    for (const [file, load] of Object.entries(modules)) {
      const mod = await load();
      for (const method of METHODS) {
        const handler = mod[method] as ((req: Request, ctx: unknown) => Promise<Response>) | undefined;
        if (!handler) continue;
        const req = new Request("https://swervly.test/api/community/x", {
          method,
          headers: { "content-type": "application/json" },
          body: method === "GET" ? undefined : "{}",
        });
        const res = await handler(req, { params: Promise.resolve({ id: POST_ID }) });
        expect(res.status, `${method} ${file}`).toBe(404);
        checked += 1;
      }
    }
    expect(checked).toBeGreaterThanOrEqual(11);
    expect(captured).toEqual([]);
  });

  it("both Community pages are not-found, before any sign-in check", async () => {
    expect(await digestOf(() => CommunityPage({ searchParams: Promise.resolve({}) }))).toContain("404");
    expect(await digestOf(() => CommunityPostPage({ params: Promise.resolve({ id: POST_ID }) }))).toContain("404");
  });
});

describe("signed-out visitors get 404, not a sign-in redirect", () => {
  const event = {} as NextFetchEvent;
  const visit = (pathname: string) => proxy(new NextRequest(`https://swervly.test${pathname}`), event) as Promise<Response>;

  it("both Community pages answer 404 from the proxy, before Clerk runs", async () => {
    for (const pathname of ["/community", "/community?tab=companies", `/community/posts/${POST_ID}`]) {
      const res = await visit(pathname);
      expect(res.status, pathname).toBe(404);
      expect(res.headers.get("location"), pathname).toBeNull();
    }
  });

  it("Community API routes answer a JSON 404 from the proxy", async () => {
    const res = await visit("/api/community/posts");
    expect(res.status).toBe(404);
    expect(await res.json()).toEqual({ ok: false, error: { code: "not_found", message: "Not found." } });
  });

  it("other paths still go through sign-in, including the founders' moderation API and /companies", async () => {
    for (const pathname of ["/home", "/companies", "/api/founders/community", "/communityish"]) {
      expect((await visit(pathname)).status, pathname).toBe(307);
    }
    expect(communityHiddenResponse("/founders")).toBeNull();
    expect(communityHiddenResponse("/api/founders/community")).toBeNull();
  });
});

describe("no page links to Community", () => {
  it("the nav has no Community link", () => {
    expect(renderToStaticMarkup(<AppNav account={null} />)).not.toMatch(COMMUNITY_HREF);
  });

  it("the work-style card has no Share to Community button, even when asked for", () => {
    const card = archetypeFor({ extraversion: 12, agreeableness: 12, conscientiousness: 19, neuroticism: 12, openness: 12 });
    const html = renderToStaticMarkup(<ArchetypeCard card={card} share={{ agreed: true }} />);
    expect(html).not.toContain("Share to Community");
    expect(html).not.toMatch(COMMUNITY_HREF);
  });

  it("career pages and the career map give no discussion links", () => {
    for (const role of COMMUNITY_ROLE_IDS) expect(discussionLinksForRole(role)).toEqual([]);
    const graph = atlasGraph();
    const mech: AtlasNodeId = "occ:onet:17-2141.00";
    expect(discussionLinksForNode(graph, mech)).toEqual([]);
    const html = renderToStaticMarkup(<FromStudentsCard discussions={discussionLinksForNode(graph, mech)} />);
    expect(html).not.toContain("in Community");
    expect(html).not.toMatch(COMMUNITY_HREF);
  });

  it("Direction career cards link to /companies and never to Community", () => {
    const html = renderToStaticMarkup(
      <CareerSuggestions
        initialLabel="Roles"
        initialSuggestions={[
          { roleType: "software", roleLabel: "Software", reason: "x", parts: [{ kind: "quiz", text: "x" }], source: "rules", evidenceLabel: RULES_EVIDENCE_LABEL },
        ]}
        initialExhausted={false}
        interestedRoles={[]}
        hasPriorities
      />,
    );
    expect(html).not.toContain("Ask students about");
    expect(html).not.toMatch(COMMUNITY_HREF);
    expect(html).toContain('href="/companies"');
  });

  it("the retired explore page sends students to /companies", async () => {
    const digest = await digestOf(() => CareerExplorePage());
    expect(digest).toContain(";/companies;");
  });

  it("company pages show shared notes without comments, and load no comments", async () => {
    const base: ReviewForAggregate = {
      userId: "u1", major: "Electrical Engineering", wouldReturn: "yes", rotationNumber: 1,
      enjoyment: 4, learning: 4, mentorship: 4, clarityGained: 4, skillsUsed: [], payHourly: null,
      freeText: null, shareFreeText: false,
    };
    // Two students, so the major's view is visible (same fixture as review-comments.test.tsx).
    const reviews = [
      { ...base, reviewId: REVIEW_ID, freeText: "Bring boots.", shareFreeText: true },
      { ...base, reviewId: "00000000-0000-4000-8000-0000000000a2", userId: "u2" },
    ];
    const comment: CommentView = {
      id: "00000000-0000-4000-8000-0000000000c1", body: "Did you need your own boots?", hidden: false, createdAt: new Date(),
      editedAt: null, helpfulCount: 0, helpedByMe: false, mine: false, canEdit: false,
    };
    const html = renderToStaticMarkup(
      <PublicMajorSection view={aggregateForMajor(reviews, "Electrical Engineering", [])} threads={{ comments: { [REVIEW_ID]: [comment] }, agreed: false }} />,
    );
    expect(html).toContain("Bring boots.");
    expect(html).not.toContain("Did you need your own boots?");
    expect(html).not.toContain("Post comment");
    expect(html).not.toContain("Community rules");

    expect(await noteCommentsFor({ id: "00000000-0000-4000-8000-000000000001" } as User, [REVIEW_ID])).toEqual({});
    expect(captured).toEqual([]);
  });

  it("founders can still moderate from the queue: full text inline, no link into hidden Community", () => {
    const item: QueueItem = {
      target: "comment", id: "00000000-0000-4000-8000-0000000000c2", status: "visible", statusVersion: 1,
      title: "Is the night shift worth it?", body: "Full reported answer text, every word of it.", postId: POST_ID,
      createdAt: new Date(), reports: [],
    };
    const html = renderToStaticMarkup(<ModerationQueue reported={[item]} hidden={[]} />);
    expect(html).toContain("Is the night shift worth it?");
    expect(html).toContain("Full reported answer text, every word of it.");
    expect(html).toContain("Keep visible");
    expect(html).not.toContain("Read in context");
    expect(html).not.toMatch(COMMUNITY_HREF);
  });
});

describe("no source file links to Community", () => {
  /**
   * Community's own code is hidden with it: its pages and routes 404 (tested above), and the
   * components they use render only there or behind COMMUNITY_ENABLED (rendering tests above).
   * Files from those folders that visible pages use (/founders, and /companies with everything its
   * directory loads and renders) are scanned anyway.
   */
  const HIDDEN_WITH_COMMUNITY = ["src/app/(app)/community/", "src/app/api/community/", "src/features/community/"];
  const SCANNED_ANYWAY = new Set([
    "src/features/community/components/moderation-queue.tsx",
    "src/features/community/components/companies-directory.tsx",
    "src/features/community/directory.ts",
    "src/features/community/directory-filter.ts",
  ]);

  /** Founders/moderation files only. Each entry: why it may mention a Community path. */
  const ALLOWLIST: Record<string, string> = {
    // Founders-only queue: calls the founders' moderation API; its "Read in context" link renders only while COMMUNITY_ENABLED.
    "src/features/community/components/moderation-queue.tsx": "founders moderation",
  };

  /** Module paths (imports, comments naming a folder) are not links. */
  function withoutModulePaths(text: string): string {
    return text.replace(/(@\/|src\/)(features|app\/\(app\)|app\/api)\/community/g, "");
  }

  const LINK = /\/community|ROUTES\.(community|foundersCommunity)\w*/;

  function sourceFiles(): string[] {
    const fromSrc = walk(path.join(ROOT, "src"));
    const fromPublic = walk(path.join(ROOT, "public"));
    return [...fromSrc, ...fromPublic, path.join(ROOT, "next.config.ts")].filter((file) =>
      /\.(ts|tsx|js|mjs|json|xml|txt|html|md|webmanifest)$/.test(file),
    );
  }

  it("no file outside Community's own code mentions a Community path, except the allowlist", () => {
    const offenders: string[] = [];
    for (const file of sourceFiles()) {
      const name = rel(file);
      if (name === "src/lib/constants.ts") continue; // checked on its own below
      if (HIDDEN_WITH_COMMUNITY.some((prefix) => name.startsWith(prefix)) && !SCANNED_ANYWAY.has(name)) continue;
      if (name in ALLOWLIST) continue;
      readFileSync(file, "utf8")
        .split("\n")
        .forEach((line, index) => {
          if (LINK.test(withoutModulePaths(line))) offenders.push(`${name}:${index + 1}: ${line.trim()}`);
        });
    }
    expect(offenders).toEqual([]);
  });

  it("the route table only defines the Community paths, nothing else there uses them", () => {
    const lines = readFileSync(path.join(ROOT, "src/lib/constants.ts"), "utf8").split("\n");
    const mentions = lines.filter((line) => /\/community/.test(line));
    expect(mentions.length).toBeGreaterThan(0);
    for (const line of mentions) expect(line).toMatch(/^\s+(community\w*|foundersCommunityApi): "\/[^"]*",?\s*$/);
  });

  it("allowlist entries are founders/moderation files that exist", () => {
    for (const name of Object.keys(ALLOWLIST)) {
      expect(name).toMatch(/moderation|founders/);
      expect(statSync(path.join(ROOT, name)).isFile()).toBe(true);
    }
  });
});
