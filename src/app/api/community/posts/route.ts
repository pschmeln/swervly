import { handle, ok, parseBody } from "@/lib/api";
import { apiOnboardedUser } from "@/lib/auth";
import { PostInput } from "@/features/community/rules";
import { createPost } from "@/features/community/server";
import { requireCommunityApi } from "@/features/community/enabled";

export const POST = handle(async (req) => {
  requireCommunityApi();
  const user = await apiOnboardedUser();
  const input = await parseBody(req, PostInput);
  return ok(await createPost(user, input));
});
