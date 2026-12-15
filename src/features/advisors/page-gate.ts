import { redirect } from "next/navigation";
import type { User } from "@/db/schema";
import { needsPolicyAgreement } from "@/features/privacy/policy-version";
import { requireUser } from "@/lib/auth";
import { ROUTES } from "@/lib/constants";

/**
 * The first call in every /advisors page and server action. The (app) layout also redirects
 * people below the current policy, but Next renders a layout and its page at the same time, so
 * the page could still run its queries (and write view-log rows). This stops it before any query.
 * API routes get the same rule from apiUser() (403 policy_outdated).
 */
export async function requireAdvisorPageUser(): Promise<User> {
  const user = await requireUser();
  if (needsPolicyAgreement(user)) redirect(ROUTES.privacyUpdate);
  return user;
}
