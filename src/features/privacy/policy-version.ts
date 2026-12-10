/**
 * Version of the privacy policy (/privacy) and the onboarding consent text.
 * v1: up to Nov 21, 2026. v2: home city and radius replace the Cincinnati-only choice,
 * optional work city on co-ops (Stage 3, PR 3.1). v3: who invited whom, invite codes, and
 * referral points. v4: school advisors see school-wide totals without names, and roster totals
 * for students who opted in (Stage 6, PR 6.2). v5: required Terms of Use; school advisors may be
 * given access to the whole account except anonymous co-op feedback authors and feedback to
 * Swervly; AI features through OpenRouter (P3). Below v5, pages redirect to the agree screen and
 * the API refuses with policy_outdated (apiUser), except agreeing, /api/me, export, delete and
 * stopping an old advisor opt-in.
 *
 * Raise it only when a change affects people who already agreed (what is collected, who can
 * see it, what it is used for). Everyone below the current version is asked to agree again
 * before using the app (see needsPolicyAgreement).
 */
export const PRIVACY_POLICY_VERSION = 5;

/** Last updated date shown on /privacy. */
export const PRIVACY_POLICY_UPDATED = "December 10, 2026";

/** True for someone who agreed to an older policy. People who never agreed go through onboarding. */
export function needsPolicyAgreement(user: { consentPrivacyAt: Date | null; privacyPolicyVersion: number | null }): boolean {
  return user.consentPrivacyAt != null && (user.privacyPolicyVersion ?? 0) < PRIVACY_POLICY_VERSION;
}
