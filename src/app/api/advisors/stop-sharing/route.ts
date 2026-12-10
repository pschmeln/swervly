import { handle, ok, parseBody } from "@/lib/api";
import { apiUser } from "@/lib/auth";
import { stopAllAdvisorSharing } from "@/features/advisors/access";
import { StopSharingInput } from "@/features/advisors/schemas";

/**
 * A student stops sharing under the old advisor opt-in (P3, M6). Works before agreeing to the
 * current terms, from the agree screen: v4 promised students could stop at any time.
 */
export const POST = handle(async (req) => {
  const user = await apiUser({ allowOutdatedPolicy: true });
  await parseBody(req, StopSharingInput);
  await stopAllAdvisorSharing(user.id);
  return ok({ stopped: true });
});
