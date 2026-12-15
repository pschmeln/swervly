import { CheckinInput } from "@/features/action/weekly-schemas";
import { saveCheckin } from "@/features/action/weekly-server";
import { handle, ok, parseBody } from "@/lib/api";
import { apiOnboardedUser } from "@/lib/auth";

/** Save a weekly check-in for the caller's own active project. */
export const POST = handle(async (req) => {
  const user = await apiOnboardedUser();
  const input = await parseBody(req, CheckinInput);
  return ok(await saveCheckin(user.id, input));
});
