import { BulletPlanInput } from "@/features/action/complete";
import { startNextProject } from "@/features/action/complete-server";
import { handle, ok, parseBody } from "@/lib/api";
import { apiOnboardedUser } from "@/lib/auth";

/** Archive the finished project and open a draft at setup step 2. */
export const POST = handle(async (req) => {
  const user = await apiOnboardedUser();
  const input = await parseBody(req, BulletPlanInput);
  return ok(await startNextProject(user.id, input.planId));
});
