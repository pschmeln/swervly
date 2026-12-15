import { z } from "zod";
import { MAX_MESSAGE_CHARS } from "@/lib/ai/caps";

/** Room for the <user_data> wrapper so a plain question still fits the chat cap. */
const WRAP_ROOM = 80;

/**
 * The chat body. No school id and no user id: those come from the approved-advisor check.
 * Unknown keys are rejected, so a student id cannot be posted as a school.
 */
export const AdvisorChatBody = z
  .object({
    threadId: z.uuid().optional(),
    message: z.string().trim().min(1).max(MAX_MESSAGE_CHARS - WRAP_ROOM),
  })
  .strict();

export type AdvisorChatBodyInput = z.infer<typeof AdvisorChatBody>;
