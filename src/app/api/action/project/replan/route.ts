import { ReplanInput } from "@/features/action/weekly-schemas";
import { proposeChange } from "@/features/action/weekly-server";
import { handle, ok, parseBody } from "@/lib/api";
import { apiOnboardedUser } from "@/lib/auth";

/** Propose a schedule change. Nothing is saved until the student accepts it. */
export const POST = handle(async (req) => {
  const user = await apiOnboardedUser();
  const input = await parseBody(req, ReplanInput);
  return ok(await proposeChange(user.id, input));
});
