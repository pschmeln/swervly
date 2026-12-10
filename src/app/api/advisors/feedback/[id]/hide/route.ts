import { z } from "zod";
import { ApiError, handle, ok } from "@/lib/api";
import { apiUser } from "@/lib/auth";
import { hideCoopFeedback, requireFeedbackAdvisor } from "@/features/coop-feedback/advisor";

/** An advisor hides a co-op feedback item they can see (abuse or spam). No request body. */
export const POST = handle(async (_req, ctx) => {
  const user = await apiUser();
  const advisor = await requireFeedbackAdvisor(user);
  const { id } = await ctx.params;
  if (typeof id !== "string" || !z.uuid().safeParse(id).success) throw new ApiError(404, "not_found", "Not found.");
  return ok(await hideCoopFeedback(advisor, id));
});
