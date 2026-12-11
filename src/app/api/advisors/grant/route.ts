import { z } from "zod";
import { ApiError, handle, parseBody } from "@/lib/api";
import { apiOnboardedUser } from "@/lib/auth";
import { GRANT_CLOSED_MESSAGE } from "@/features/advisors/copy";

/**
 * The old advisor opt-in toggle (item 15). Since privacy version 5 (P3) there is no opt-in, so this
 * route no longer creates, renews or changes grants: every call is refused with 403 grant_closed.
 * Ending an old grant goes through /api/advisors/stop-sharing (the agree screen).
 * An old client may still send {share: true|false, ...}: any JSON object is accepted and ignored,
 * so it gets grant_closed, not a 400. The body is never read for a value.
 */
const body = z.looseObject({});

export const POST = handle(async (req) => {
  await apiOnboardedUser();
  await parseBody(req, body);
  throw new ApiError(403, "grant_closed", GRANT_CLOSED_MESSAGE);
});
