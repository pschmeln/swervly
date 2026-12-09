import { handle, ok, parseBody } from "@/lib/api";
import { apiOnboardedUser } from "@/lib/auth";
import { TermsInput } from "@/features/community/rules";
import { agreeToCommunityTerms } from "@/features/community/server";
import { requireCommunityApi } from "@/features/community/enabled";

export const POST = handle(async (req) => {
  requireCommunityApi();
  const user = await apiOnboardedUser();
  await parseBody(req, TermsInput);
  await agreeToCommunityTerms(user.id);
  return ok({ agreed: true });
});
