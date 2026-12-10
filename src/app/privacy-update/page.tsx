import Link from "next/link";
import { redirect } from "next/navigation";
import { Suspense } from "react";
import { Card, PageShell } from "@/components/ui";
import { hasLiveAdvisorGrant } from "@/features/advisors/access";
import { StopSharingCard } from "@/features/advisors/components/stop-sharing-card";
import { POLICY_CHANGES } from "@/features/privacy/agree";
import { AgreeButton } from "@/features/privacy/components/agree-button";
import { DeleteAccountCard } from "@/features/privacy/components/delete-account-card";
import { needsPolicyAgreement, PRIVACY_POLICY_UPDATED, PRIVACY_POLICY_VERSION } from "@/features/privacy/policy-version";
import { requireUser } from "@/lib/auth";
import { ROUTES } from "@/lib/constants";

export const metadata = { title: "Privacy Policy and Terms update" };

const linkClass =
  "inline-flex min-h-12 items-center font-medium text-[#1d4ed8] underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent focus-visible:ring-offset-2";

/**
 * The one "I agree" screen (L5), shown before anything else to students who agreed to an older
 * Privacy Policy. Outside the (app) group so the gate in its layout does not loop. Someone who
 * doesn't agree can only download their data, delete their account or stop an old advisor opt-in
 * here: the API refuses everything else with policy_outdated (apiUser).
 */
export default function PrivacyUpdatePage() {
  return (
    <Suspense fallback={<p className="px-4 py-6 text-ink-2">Loading…</p>}>
      <PrivacyUpdate />
    </Suspense>
  );
}

async function PrivacyUpdate() {
  const user = await requireUser();
  if (!needsPolicyAgreement(user)) redirect(ROUTES.home);
  const changes = POLICY_CHANGES[PRIVACY_POLICY_VERSION] ?? [];
  const sharing = await hasLiveAdvisorGrant(user.id);

  return (
    <PageShell
      title="We updated our Privacy Policy and Terms"
      description={`Updated ${PRIVACY_POLICY_UPDATED}. Please read what changed. You need to agree to keep using Swervly.`}
    >
      <Card>
        <h2 className="text-lg font-semibold">What changed</h2>
        <ul className="mt-2 grid list-disc gap-2 pl-5 text-ink-2">
          {changes.map((line) => (
            <li key={line}>{line}</li>
          ))}
        </ul>
        <p className="mt-2 flex flex-wrap gap-x-4">
          <Link href={ROUTES.privacy} target="_blank" rel="noopener noreferrer" className={linkClass}>
            Read the full Privacy Policy
            <span className="sr-only"> (opens in a new tab)</span>
          </Link>
          <Link href={ROUTES.terms} target="_blank" rel="noopener noreferrer" className={linkClass}>
            Read the Terms of Use
            <span className="sr-only"> (opens in a new tab)</span>
          </Link>
        </p>
        <div className="mt-4">
          <AgreeButton version={PRIVACY_POLICY_VERSION} />
        </div>
      </Card>
      <Card>
        <h2 className="text-lg font-semibold">If you don&apos;t agree</h2>
        <p className="mt-2 text-ink-2">
          You can&apos;t use the rest of Swervly without agreeing. You can still download a copy of your
          account data and delete your account. Questions go to{" "}
          <a href="mailto:support@swervly.com" className="font-medium underline">
            support@swervly.com
          </a>
          .
        </p>
        <p className="mt-1">
          <a href={ROUTES.accountExport} className={linkClass}>
            Download my data
          </a>
        </p>
      </Card>
      {sharing ? <StopSharingCard /> : null}
      <DeleteAccountCard />
    </PageShell>
  );
}
