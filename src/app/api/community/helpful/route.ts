import { handle, ok, parseBody } from "@/lib/api";
import { apiOnboardedUser } from "@/lib/auth";
import { HelpfulInput } from "@/features/community/rules";
import { setHelpful } from "@/features/community/server";
import { requireCommunityApi } from "@/features/community/enabled";

export const PUT = handle(async (req) => {
  requireCommunityApi();
  const user = await apiOnboardedUser();
  const input = await parseBody(req, HelpfulInput);
  await setHelpful(user, input.target, input.id, input.on);
  return ok({ on: input.on });
});
