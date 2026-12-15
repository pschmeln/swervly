import { BulletPlanInput } from "@/features/action/complete";
import { skipServiceFeedback } from "@/features/action/complete-server";
import { handle, ok, parseBody } from "@/lib/api";
import { apiOnboardedUser } from "@/lib/auth";

/** Hide the service-feedback card for this project without saving a row. */
export const POST = handle(async (req) => {
  const user = await apiOnboardedUser();
  const input = await parseBody(req, BulletPlanInput);
  return ok(await skipServiceFeedback(user.id, input.planId));
});
