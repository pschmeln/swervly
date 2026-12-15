import { z } from "zod";
import { Button, Card, PageShell } from "@/components/ui";
import { AdvisorDashboardView } from "@/features/advisors/components/advisor-dashboard";
import { AdvisorRequestForm } from "@/features/advisors/components/advisor-request-form";
import { ADVISOR_INTRO, APPROVED, NO_SCHOOL, PENDING, REVOKED } from "@/features/advisors/copy";
import { requireAdvisorPageUser } from "@/features/advisors/page-gate";
import { advisorDashboard } from "@/features/advisors/roster";
import { advisorStateFor, requireApprovedAdvisor } from "@/features/advisors/server";
import { loadAdvisorStats } from "@/features/advisors/stats";
import { ROUTES } from "@/lib/constants";
import { isFounderEmail } from "@/lib/founders";

export const metadata = { title: "Advisors" };

/** ?page= and ?caseload=1 for the full-access student list (P5). Anything else falls back to page 1, everyone. */
const ListQuery = z.object({
  page: z.coerce.number().int().min(1).max(10_000).catch(1),
  caseload: z.literal("1").optional().catch(undefined),
});

/** Advisor access (item 15, PR 6.1). Signed in, not necessarily onboarded as a student. */
export default async function AdvisorsPage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  // Policy gate before any query (P5).
  const user = await requireAdvisorPageUser();
  const query = ListQuery.parse(await searchParams);
  const state = await advisorStateFor(user);
  // The same server-side role check the advisor endpoints use. The school comes from that check.
  const options = { page: query.page, caseload: query.caseload === "1" };
  const advisor = state.kind === "approved" ? await requireApprovedAdvisor(user) : null;
  const dashboard = advisor ? await advisorDashboard(advisor, options) : null;
  const stats = advisor ? await loadAdvisorStats(advisor, { caseload: options.caseload }) : null;
  return (
    <PageShell title="Advisors">
      <Card>
        <p className="text-neutral-800">{ADVISOR_INTRO}</p>
        {state.kind === "no_school" ? <p className="mt-3 text-neutral-800">{NO_SCHOOL}</p> : null}
        {state.kind === "can_request" ? <AdvisorRequestForm schoolName={state.school.name} needsPrivacy={user.consentPrivacyAt == null} /> : null}
        {state.kind === "pending" || state.kind === "approved" || state.kind === "revoked" ? (
          <div className="mt-3 grid gap-1">
            <p className="font-medium text-ink break-words">
              {state.displayName} · {state.school.name}
            </p>
            <p className="text-neutral-800">{state.kind === "pending" ? PENDING : state.kind === "approved" ? APPROVED : REVOKED}</p>
          </div>
        ) : null}
      </Card>
      {dashboard && isFounderEmail(user.email) ? (
        <Card>
          <h2 className="text-lg font-semibold">Co-op feedback</h2>
          <p className="mt-2 text-neutral-700">What students said about their co-ops, grouped by employer.</p>
          <div className="mt-4">
            <Button href={ROUTES.advisorFeedback} variant="secondary" className="w-full sm:w-auto">Read co-op feedback</Button>
          </div>
        </Card>
      ) : null}
      {dashboard ? (
        <Card>
          <h2 className="text-lg font-semibold">Assistant</h2>
          <p className="mt-2 text-neutral-700">Ask a question about students at your school.</p>
          <div className="mt-4">
            <Button href={ROUTES.advisorAssistant} variant="secondary" className="w-full sm:w-auto">Ask the assistant</Button>
          </div>
        </Card>
      ) : null}
      {dashboard && stats ? <AdvisorDashboardView dashboard={dashboard} stats={stats} /> : null}
    </PageShell>
  );
}
