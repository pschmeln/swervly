import { notFound } from "next/navigation";
import { ApiError } from "@/lib/api";
import { COMMUNITY_ENABLED } from "@/lib/audience";

/**
 * Community's on/off gates (L4: hidden for everyone for now). The switch is COMMUNITY_ENABLED in
 * src/lib/audience.ts. Founders' moderation (the Founders page and its moderation API) is never gated.
 */

/** Student-facing Community paths: Community's pages and its API routes (not the founders' API). */
const COMMUNITY_PATH = /^\/(api\/)?community(\/|$)/;

const NOT_FOUND_MESSAGE = "Not found.";

/**
 * Called first in src/proxy.ts, before Clerk, so a hidden Community path is a 404 for everyone,
 * signed in or out, instead of a sign-in redirect. Null when the path isn't hidden.
 */
export function communityHiddenResponse(pathname: string): Response | null {
  if (COMMUNITY_ENABLED || !COMMUNITY_PATH.test(pathname)) return null;
  if (pathname.startsWith("/api/")) {
    return Response.json({ ok: false, error: { code: "not_found", message: NOT_FOUND_MESSAGE } }, { status: 404 });
  }
  return new Response("This page could not be found.", { status: 404, headers: { "content-type": "text/plain; charset=utf-8" } });
}

/** First line of every Community route handler: 404 while Community is hidden. */
export function requireCommunityApi(): void {
  if (!COMMUNITY_ENABLED) throw new ApiError(404, "not_found", NOT_FOUND_MESSAGE);
}

/** First line of every Community page: Next's not-found while Community is hidden. */
export function requireCommunityPage(): void {
  if (!COMMUNITY_ENABLED) notFound();
}
