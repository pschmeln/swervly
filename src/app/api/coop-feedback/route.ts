import { handle, parseBody } from "@/lib/api";
import { apiOnboardedUser } from "@/lib/auth";
import { CoopFeedbackInput } from "@/features/coop-feedback/schemas";
import { createCoopFeedback } from "@/features/coop-feedback/server";

/** Send anonymous co-op feedback (P4). The school comes from the sign-in email, never the body. */
export const POST = handle(async (req) => {
  const user = await apiOnboardedUser();
  const body = await parseBody(req, CoopFeedbackInput);
  const data = await createCoopFeedback(user, body);
  return Response.json({ ok: true, data }, { status: 201 });
});
