import { headers } from "next/headers";
import { Button, Card, PageShell } from "@/components/ui";
import { studentAdvisorState } from "@/features/advisors/access";
import { AdvisorSharing } from "@/features/advisors/components/advisor-sharing";
import { SettingsForm } from "@/features/profile/components/settings-form";
import { referralSummary } from "@/features/profile/referrals";
import { hasOutdatedShareReviewsConsent, hasShareReviewsConsent } from "@/features/privacy/share-consent";
import { requireUser } from "@/lib/auth";
import { ROUTES } from "@/lib/constants";
import { isFounderEmail } from "@/lib/founders";

export const metadata = { title: "Settings" };

export default async function SettingsPage() {
  const user = await requireUser();
  const [headerList, summary, advisorState] = await Promise.all([headers(), referralSummary(user.id), studentAdvisorState(user)]);
  const host = headerList.get("x-forwarded-host") ?? headerList.get("host") ?? "app.swervly.com";
  const proto = headerList.get("x-forwarded-proto") ?? "https";

  return (
    <PageShell title="Settings">
      <SettingsForm
        shareFreeTextDefault={user.shareFreeTextDefault}
        shareReviewsConsent={hasShareReviewsConsent(user)}
        shareReviewsConsentOutdated={hasOutdatedShareReviewsConsent(user)}
        inviteHref={`${proto}://${host}/invite/${user.referralCode}`}
        finishedCount={summary.finishedOnboardings}
        points={summary.points}
        founder={isFounderEmail(user.email)}
      />
      <AdvisorSharing state={advisorState} />
      <Card>
        <h2 className="text-lg font-semibold">Anonymous co-op feedback</h2>
        <p className="mt-2 text-neutral-700">Tell your school&apos;s co-op advisors how a co-op went, without your name.</p>
        <div className="mt-4">
          <Button href={ROUTES.coopFeedback} variant="secondary" className="w-full sm:w-auto">Send or manage feedback</Button>
        </div>
      </Card>
    </PageShell>
  );
}
