import { notFound } from "next/navigation";
import { PageShell } from "@/components/ui";
import { advisorCoopFeedback, requireFeedbackAdvisor } from "@/features/coop-feedback/advisor";
import { AdvisorFeedbackPage } from "@/features/coop-feedback/components/advisor-feedback";
import type { AdvisorFeedbackView } from "@/features/coop-feedback/release";
import { requireAdvisorPageUser } from "@/features/advisors/page-gate";
import { ApiError } from "@/lib/api";

export const metadata = { title: "Co-op feedback" };

/**
 * Co-op feedback for an approved advisor's own school (P4). Founders only until P5's
 * ADVISOR_FULL_ACCESS (L3). Anyone else gets a plain 404.
 */
export default async function AdvisorFeedbackRoute() {
  const user = await requireAdvisorPageUser();
  let view: AdvisorFeedbackView;
  try {
    view = await advisorCoopFeedback(await requireFeedbackAdvisor(user));
  } catch (error) {
    if (error instanceof ApiError && error.status === 404) notFound();
    throw error;
  }
  return (
    <PageShell title="Co-op feedback">
      <AdvisorFeedbackPage view={view} />
    </PageShell>
  );
}
