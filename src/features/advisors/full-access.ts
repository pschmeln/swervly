import { isFounderEmail } from "@/lib/founders";

/**
 * Full advisor access (P5, L2, L3). An approved advisor with full access sees every student whose
 * sign-in domain belongs to their school, without the old opt-in grant, once that student has
 * agreed to privacy version FULL_ACCESS_MIN_POLICY or later.
 *
 * L3: nobody outside the founders gets it until a lawyer has reviewed it. The value is a code
 * constant, not an env var, so widening it needs a reviewed pull request (and changing the test
 * that pins it).
 */
export const FULL_ACCESS_MIN_POLICY = 5;

export type FullAccessMode = "off" | "founders";

export const ADVISOR_FULL_ACCESS: FullAccessMode = "founders";

/** Whether an approved advisor signed in with this email gets full access. From the session only. */
export function fullAccessFor(email: string, mode: FullAccessMode = ADVISOR_FULL_ACCESS): boolean {
  return mode === "founders" && isFounderEmail(email);
}
