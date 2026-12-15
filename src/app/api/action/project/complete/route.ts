import { finishProject } from "@/features/action/complete-server";
import { FinishInput } from "@/features/action/complete";
import { handle, ok, parseBody } from "@/lib/api";
import { apiOnboardedUser } from "@/lib/auth";

/** Save the four finish answers on the caller's own active project. */
export const POST = handle(async (req) => {
  const user = await apiOnboardedUser();
  const input = await parseBody(req, FinishInput);
  return ok(await finishProject(user.id, input));
});
