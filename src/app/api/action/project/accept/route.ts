import { acceptOwnedProject } from "@/features/action/generate-server";
import { handle, ok, parseBody } from "@/lib/api";
import { apiOnboardedUser } from "@/lib/auth";
import { z } from "zod";

const AcceptInput = z.object({ planId: z.uuid(), project: z.unknown() }).strict();

/** Save the checked project on the caller's own draft and write its weekly tasks. */
export const POST = handle(async (req) => {
  const user = await apiOnboardedUser();
  const input = await parseBody(req, AcceptInput);
  return ok(await acceptOwnedProject({ id: user.id, year: user.year }, input.planId, input.project));
});
