import { saveSetupTimeframe } from "@/features/action/setup-server";
import { SetupTimeframeInput } from "@/features/action/setup-rules";
import { handle, ok, parseBody } from "@/lib/api";
import { apiOnboardedUser } from "@/lib/auth";

/** Save hours, weeks, and budget on the caller's draft plan. */
export const POST = handle(async (req) => {
  const user = await apiOnboardedUser();
  const input = await parseBody(req, SetupTimeframeInput);
  return ok(await saveSetupTimeframe(user.id, input));
});
