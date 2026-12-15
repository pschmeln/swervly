import { answerAdvisor } from "@/features/advisors/assistant/chat";
import { ASSISTANT_UNAVAILABLE } from "@/features/advisors/assistant/copy";
import { AdvisorChatBody } from "@/features/advisors/assistant/schema";
import { isMissingAdvisorChatTable } from "@/features/advisors/assistant/store";
import { requireApprovedAdvisor } from "@/features/advisors/server";
import { ApiError, handle, ok, parseBody } from "@/lib/api";
import { apiUser } from "@/lib/auth";

/** Approved advisors only. The school and the user id come from requireApprovedAdvisor, not the body. */
export const POST = handle(async (req) => {
  const user = await apiUser();
  const advisor = await requireApprovedAdvisor(user);
  const body = await parseBody(req, AdvisorChatBody);
  try {
    return ok(await answerAdvisor({
      user,
      advisor,
      threadId: body.threadId,
      message: body.message,
      abortSignal: req.signal,
    }));
  } catch (error) {
    if (isMissingAdvisorChatTable(error)) {
      throw new ApiError(503, "assistant_unavailable", ASSISTANT_UNAVAILABLE);
    }
    throw error;
  }
});
