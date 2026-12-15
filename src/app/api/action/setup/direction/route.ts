import { saveSetupDirection } from "@/features/action/setup-server";
import { SetupDirectionInput } from "@/features/action/setup-rules";
import { handle, ok, parseBody } from "@/lib/api";
import { apiOnboardedUser } from "@/lib/auth";

/** Save a draft plan for the career Direction already has. No career id is accepted from the body. */
export const POST = handle(async (req) => {
  const user = await apiOnboardedUser();
  await parseBody(req, SetupDirectionInput);
  return ok(await saveSetupDirection(user.id));
});
