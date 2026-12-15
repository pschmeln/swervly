import { z } from "zod";
import { feedbackCsv, listFounderFeedback } from "@/features/action/founder-feedback";
import { handle, ok, parseBody, ApiError } from "@/lib/api";
import { apiUser } from "@/lib/auth";
import { isFounderEmail } from "@/lib/founders";

const FounderFeedbackInput = z
  .object({
    occupationId: z.string().trim().max(80).optional(),
    from: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(),
    to: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(),
    format: z.enum(["json", "csv"]).optional(),
  })
  .strict();

/** Founder-only list or CSV of service feedback. */
export const POST = handle(async (req) => {
  const user = await apiUser();
  // Checked on every request, before the body is read. Non-founders get the same 404 as a missing route.
  if (!isFounderEmail(user.email)) throw new ApiError(404, "not_found", "Not found.");
  const input = await parseBody(req, FounderFeedbackInput);
  const report = await listFounderFeedback({
    occupationId: input.occupationId || undefined,
    from: input.from,
    to: input.to,
  });
  if (input.format === "csv") {
    return new Response(feedbackCsv(report), {
      headers: {
        "content-type": "text/csv; charset=utf-8",
        "content-disposition": 'attachment; filename="swervly-feedback.csv"',
      },
    });
  }
  return ok(report);
});
