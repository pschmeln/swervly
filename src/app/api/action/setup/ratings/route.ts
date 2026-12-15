import { saveSetupRatings } from "@/features/action/setup-server";
import { SetupRatingsInput } from "@/features/action/setup-rules";
import { handle, ok, parseBody } from "@/lib/api";
import { apiOnboardedUser } from "@/lib/auth";

/** Save self ratings for the caller's direction. finish is refused while any skill is unrated. */
export const POST = handle(async (req) => {
  const user = await apiOnboardedUser();
  const input = await parseBody(req, SetupRatingsInput);
  return ok(await saveSetupRatings(user.id, input));
});
