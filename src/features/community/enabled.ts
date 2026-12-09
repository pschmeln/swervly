import { notFound } from "next/navigation";
import { ApiError } from "@/lib/api";
import { COMMUNITY_ENABLED } from "@/lib/audience";

/**
 * Community's on/off gates (L4: hidden for everyone for now). The switch is COMMUNITY_ENABLED in
 * src/lib/audience.ts. Founders' moderation (the Founders page and its moderation API) is never gated.
 * The proxy's path check is in ./enabled-path.ts, which has no imports.
 */

const NOT_FOUND_MESSAGE = "Not found.";

/** First line of every Community route handler: 404 while Community is hidden. */
export function requireCommunityApi(): void {
  if (!COMMUNITY_ENABLED) throw new ApiError(404, "not_found", NOT_FOUND_MESSAGE);
}

/** First line of every Community page: Next's not-found while Community is hidden. */
export function requireCommunityPage(): void {
  if (!COMMUNITY_ENABLED) notFound();
}
