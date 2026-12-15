import { ChatInput } from "@/features/action/weekly-schemas";
import { streamProjectChat } from "@/features/action/weekly-server";
import { handle, parseBody } from "@/lib/api";
import { apiOnboardedUser } from "@/lib/auth";

/** Coach on the caller's own active project. The plan id must already be that plan. */
export const POST = handle(async (req) => {
  const user = await apiOnboardedUser();
  const input = await parseBody(req, ChatInput);
  return streamProjectChat(user.id, input, req.signal);
});
