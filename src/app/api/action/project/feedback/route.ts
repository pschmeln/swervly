import { ServiceFeedbackInput } from "@/features/action/complete";
import { saveServiceFeedback } from "@/features/action/complete-server";
import { handle, ok, parseBody } from "@/lib/api";
import { apiOnboardedUser } from "@/lib/auth";

/** One service-feedback row for the caller's finished project. */
export const POST = handle(async (req) => {
  const user = await apiOnboardedUser();
  const input = await parseBody(req, ServiceFeedbackInput);
  return ok(await saveServiceFeedback(user.id, input));
});
