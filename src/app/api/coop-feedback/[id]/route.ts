import { z } from "zod";
import { ApiError, handle, ok, parseBody } from "@/lib/api";
import { apiOnboardedUser } from "@/lib/auth";
import { CoopFeedbackEdit } from "@/features/coop-feedback/schemas";
import { deleteOwnCoopFeedback, updateOwnCoopFeedback } from "@/features/coop-feedback/server";

/** A malformed id is "not found", like an id that belongs to someone else. */
async function feedbackIdFrom(ctx: { params: Promise<Record<string, string | string[]>> }): Promise<string> {
  const { id } = await ctx.params;
  if (typeof id !== "string" || !z.uuid().safeParse(id).success) throw new ApiError(404, "not_found", "Not found.");
  return id;
}

export const PATCH = handle(async (req, ctx) => {
  const user = await apiOnboardedUser();
  const id = await feedbackIdFrom(ctx);
  const body = await parseBody(req, CoopFeedbackEdit);
  return ok(await updateOwnCoopFeedback(user.id, id, body));
});

export const DELETE = handle(async (_req, ctx) => {
  const user = await apiOnboardedUser();
  const id = await feedbackIdFrom(ctx);
  return ok(await deleteOwnCoopFeedback(user.id, id));
});
