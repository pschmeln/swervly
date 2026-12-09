/**
 * The proxy's half of hiding Community (L4). No imports on purpose: src/proxy.ts bundles this,
 * and nothing else should ride along. The page and API gates are in ./enabled.ts.
 */

/** Student-facing Community paths: Community's pages and its API routes (not the founders' API). */
const COMMUNITY_PATH = /^\/(api\/)?community(\/|$)/;

/**
 * Called first in src/proxy.ts, before Clerk, so a hidden Community path is a 404 for everyone,
 * signed in or out, instead of a sign-in redirect. `enabled` is COMMUNITY_ENABLED from
 * src/lib/audience.ts. Null when the path isn't hidden.
 */
export function communityHiddenResponse(pathname: string, enabled: boolean): Response | null {
  if (enabled || !COMMUNITY_PATH.test(pathname)) return null;
  if (pathname.startsWith("/api/")) {
    return Response.json({ ok: false, error: { code: "not_found", message: "Not found." } }, { status: 404 });
  }
  return new Response("This page could not be found.", { status: 404, headers: { "content-type": "text/plain; charset=utf-8" } });
}
