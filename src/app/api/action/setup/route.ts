import { loadPlanSetup } from "@/features/action/setup-server";
import { handle, ok } from "@/lib/api";
import { apiOnboardedUser } from "@/lib/auth";

/** The signed-in student's My plan setup. The user id comes from the session. */
export const GET = handle(async () => {
  const user = await apiOnboardedUser();
  return ok(await loadPlanSetup(user.id));
});
