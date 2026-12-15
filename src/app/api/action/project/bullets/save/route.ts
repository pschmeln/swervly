import { SaveBulletsInput } from "@/features/action/complete";
import { updateResumeBullets } from "@/features/action/complete-server";
import { handle, ok, parseBody } from "@/lib/api";
import { apiOnboardedUser } from "@/lib/auth";

/** Save the caller's edited bullets. This does not call a model. */
export const POST = handle(async (req) => {
  const user = await apiOnboardedUser();
  const input = await parseBody(req, SaveBulletsInput);
  return ok(await updateResumeBullets(user.id, input));
});
