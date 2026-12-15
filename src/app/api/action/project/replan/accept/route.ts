import { AcceptReplanInput } from "@/features/action/weekly-schemas";
import { acceptChange } from "@/features/action/weekly-server";
import { handle, ok, parseBody } from "@/lib/api";
import { apiOnboardedUser } from "@/lib/auth";

/** Accept a schedule change that still passes the hours and budget checks. */
export const POST = handle(async (req) => {
  const user = await apiOnboardedUser();
  const input = await parseBody(req, AcceptReplanInput);
  return ok(await acceptChange(user.id, input));
});
