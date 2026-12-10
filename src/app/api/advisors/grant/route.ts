import { ApiError, handle } from "@/lib/api";
import { apiOnboardedUser } from "@/lib/auth";
import { GRANT_CLOSED_MESSAGE } from "@/features/advisors/copy";

/**
 * The old advisor opt-in toggle (item 15). Since privacy version 5 (P3) there is no opt-in, so this
 * route no longer creates, renews or changes grants: every call is refused with 403 grant_closed.
 * Ending an old grant goes through /api/advisors/stop-sharing (the agree screen).
 */
export const POST = handle(async () => {
  await apiOnboardedUser();
  throw new ApiError(403, "grant_closed", GRANT_CLOSED_MESSAGE);
});
