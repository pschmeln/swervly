import { generateOwnedProject } from "@/features/action/generate-server";
import { handle, ok, parseBody } from "@/lib/api";
import { apiOnboardedUser } from "@/lib/auth";
import { z } from "zod";

const GenerateInput = z.object({ planId: z.uuid() }).strict();

/** Generate a project for the caller's own draft. The plan id must be that draft. */
export const POST = handle(async (req) => {
  const user = await apiOnboardedUser();
  const input = await parseBody(req, GenerateInput);
  return ok(await generateOwnedProject({ id: user.id, year: user.year }, input.planId));
});
