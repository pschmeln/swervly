import { z } from "zod";

export const COOP_FEEDBACK_CATEGORIES = ["workload", "mentorship", "safety", "pay", "culture", "other"] as const;
export type CoopFeedbackCategory = (typeof COOP_FEEDBACK_CATEGORIES)[number];

/** Matches coop_feedback_body_len in src/db/schema.ts. */
export const MAX_BODY = 2000;
export const MAX_EMPLOYER_NAME = 120;

const Category = z.enum(COOP_FEEDBACK_CATEGORIES, { error: "Choose a category." });
const Body = z.string().trim().min(1, "Write your feedback first.").max(MAX_BODY, `Keep it under ${MAX_BODY} characters.`);

/**
 * A new item. The employer is one of the student's own co-ops (checked on the server against
 * their user id) or "other" with a name. The school never comes from the body.
 */
export const CoopFeedbackInput = z
  .object({
    employer: z.discriminatedUnion("kind", [
      z.object({ kind: z.literal("rotation"), rotationId: z.uuid() }).strict(),
      z
        .object({
          kind: z.literal("other"),
          name: z.string().trim().min(1, "Name the employer.").max(MAX_EMPLOYER_NAME, `Keep the name under ${MAX_EMPLOYER_NAME} characters.`),
        })
        .strict(),
    ]),
    category: Category,
    body: Body,
    showName: z.boolean(),
  })
  .strict();
export type CoopFeedbackInput = z.infer<typeof CoopFeedbackInput>;

/** An edit. The employer stays: to change it, delete the item and send a new one. */
export const CoopFeedbackEdit = z.object({ category: Category, body: Body, showName: z.boolean() }).strict();
export type CoopFeedbackEdit = z.infer<typeof CoopFeedbackEdit>;
