import { BulletPlanInput } from "@/features/action/complete";
import { generateResumeBullets } from "@/features/action/complete-server";
import { handle, ok, parseBody } from "@/lib/api";
import { apiOnboardedUser } from "@/lib/auth";

/** Write three resume bullets for the caller's own finished project. */
export const POST = handle(async (req) => {
  const user = await apiOnboardedUser();
  const input = await parseBody(req, BulletPlanInput);
  return ok(await generateResumeBullets(user.id, input.planId));
});
