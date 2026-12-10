import { Card, PageShell } from "@/components/ui";
import { schoolForUser } from "@/features/advisors/access";
import { ADVISORS_CANT_SEND, coopOfficeFor, NO_SCHOOL_MESSAGE } from "@/features/coop-feedback/copy";
import { CoopFeedbackForm, FeedbackWarning } from "@/features/coop-feedback/components/coop-feedback-form";
import { MyCoopFeedback } from "@/features/coop-feedback/components/my-coop-feedback";
import { isAdvisorOrFounder, listOwnCoopFeedback } from "@/features/coop-feedback/server";
import { listRotations } from "@/features/review/server";
import { requireOnboardedUser } from "@/lib/auth";

export const metadata = { title: "Anonymous co-op feedback" };

const MONTH = new Intl.DateTimeFormat("en-US", { month: "long", year: "numeric", timeZone: "UTC" });

/** Send anonymous co-op feedback to the school's advisors, and see, edit or delete your own (P4, L7). */
export default async function CoopFeedbackPage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const user = await requireOnboardedUser();
  const [school, rotations, own, params, staff] = await Promise.all([
    schoolForUser(user),
    listRotations(user.id),
    listOwnCoopFeedback(user.id),
    searchParams,
    isAdvisorOrFounder(user),
  ]);
  const office = coopOfficeFor(user.school);
  // One choice per employer: two co-ops at the same company are one group for advisors anyway.
  const firstByEmployer = new Map<string, { rotationId: string; employerName: string }>();
  for (const rotation of rotations) {
    if (!firstByEmployer.has(rotation.employer.id)) firstByEmployer.set(rotation.employer.id, { rotationId: rotation.id, employerName: rotation.employer.name });
  }
  const coops = [...firstByEmployer.values()];
  const linked = rotations.find((rotation) => rotation.id === params.rotation);
  const initialRotationId = linked ? firstByEmployer.get(linked.employer.id)?.rotationId : undefined;
  const items = own.map((item) => ({
    id: item.id,
    employerName: item.employerName,
    category: item.category,
    body: item.body,
    showName: item.showName,
    hidden: item.hidden,
    locked: item.locked,
    sentLabel: `Sent ${MONTH.format(item.createdAt)}`,
  }));

  return (
    <PageShell title="Anonymous co-op feedback" description="Tell your school's co-op advisors how a co-op went.">
      <div className="flex flex-col gap-4">
        <Card>
          {staff ? (
            <p className="text-neutral-800">{ADVISORS_CANT_SEND}</p>
          ) : school ? (
            <CoopFeedbackForm coops={coops} initialRotationId={initialRotationId} office={office} />
          ) : (
            <div className="flex flex-col gap-3">
              <p className="text-neutral-800">{NO_SCHOOL_MESSAGE}</p>
              <FeedbackWarning office={office} />
            </div>
          )}
        </Card>
        <section className="flex flex-col gap-3">
          <h2 className="text-lg font-semibold text-neutral-900">Your feedback</h2>
          <MyCoopFeedback items={items} />
        </section>
      </div>
    </PageShell>
  );
}
