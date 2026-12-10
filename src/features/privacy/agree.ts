import { eq, sql } from "drizzle-orm";
import { z } from "zod";
import { db } from "@/db";
import { users } from "@/db/schema";
import { PRIVACY_POLICY_VERSION } from "./policy-version";

/** The version the student saw. A stale page (older version) is refused, so nobody agrees to text they didn't see. */
export const PolicyAgreeInput = z.object({
  version: z.literal(PRIVACY_POLICY_VERSION, { error: "The policy changed again. Reload the page." }),
});

/** Records agreement to the current policy for the signed-in student only. */
export async function agreeToPolicy(userId: string): Promise<void> {
  await db
    .update(users)
    .set({ privacyPolicyVersion: PRIVACY_POLICY_VERSION, consentPrivacyAt: sql`now()`, updatedAt: sql`now()` })
    .where(eq(users.id, userId));
}

/** What changed in each version, shown on the agree-again page. Newest last. */
export const POLICY_CHANGES: Record<number, readonly string[]> = {
  2: [
    "Your location is now a home city (any US city or town) and how far you'd go, or Open to anywhere, plus whether you're open to remote work. If you chose “Cincinnati only” or “Within a drive” before, we set your home city to Cincinnati, OH within 25 or 250 miles. You can change it on your Profile.",
    "Company lists show organizations headquartered in your area first. Nothing is hidden.",
    "You can add the city where you worked to a co-op. It's optional and not shown to other students.",
  ],
  3: [
    "We store who invited you and an invite code for your link. When a friend finishes onboarding, you earn 100 points, for up to 10 friends. Points can be spent on things coming soon.",
    "Your data download includes your invite code and points. Deleting your account removes your points. If a friend deletes their account, points you earned stay and are no longer linked to them. If the student who invited you deletes their account, your account is no longer linked to them.",
  ],
  4: [
    "Approved co-op and career advisors at your school can see totals for students who signed up with your school's email: how many finished onboarding, took the quiz and logged a co-op review, and the most common chosen directions and companies reviewed. Never names, and nothing from fewer than 2 students.",
    "Advisors can list their students' emails. Swervly keeps only a keyed hash of each address and never tells an advisor whether an address has an account. Roster totals count only students who choose to share their details with their school's advisors.",
    "Community is new: questions, advice, answers, comments on shared review notes and shared work-style cards, all shown without your name. You agree to the Community rules before you post.",
  ],
  5: [
    "If your school uses Swervly, your school's co-op advisors may be given access to everything in your Swervly account, including your profile, personality quiz results, direction, skill ratings, projects and check-ins, your chats with the project helper, and your co-op reviews, with your name. Other students still see your co-op reviews anonymously.",
    "Two things are different. Anonymous co-op feedback, when it is available, will reach your advisors without your name unless you choose to show it, and only after at least three students have sent feedback about the same employer. Feedback you send to Swervly is seen only by the Swervly team.",
    "When they are available, advisors will be able to ask Swervly's AI assistant questions about their students' data, and Swervly will use your personality results and skill ratings to personalize your projects. Features that use AI will send the information they need to AI model providers through OpenRouter.",
    "The Privacy Policy now names Swervly's error monitoring (Sentry) and product analytics (PostHog) providers and what they receive.",
    "There are now Terms of Use, and agreeing to them and to this policy is required to use Swervly. If you don't agree, you can still download your data or delete your account.",
  ],
};
