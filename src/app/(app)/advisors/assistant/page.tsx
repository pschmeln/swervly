import Link from "next/link";
import { notFound } from "next/navigation";
import { Card, PageShell } from "@/components/ui";
import { focusRing } from "@/components/ui/focus-ring";
import { ASSISTANT_UNAVAILABLE } from "@/features/advisors/assistant/copy";
import { advisorAssistantPageState } from "@/features/advisors/assistant/store";
import { AdvisorAssistantChat } from "@/features/advisors/components/advisor-assistant";
import { requireAdvisorPageUser } from "@/features/advisors/page-gate";
import { ApiError } from "@/lib/api";
import { ROUTES } from "@/lib/constants";

export const metadata = { title: "Advisor assistant" };

/** Advisor chatbot (P8). The policy gate is the first await, before any query. */
export default async function AdvisorAssistantPage() {
  const user = await requireAdvisorPageUser();
  let state: Awaited<ReturnType<typeof advisorAssistantPageState>>;
  try {
    state = await advisorAssistantPageState(user);
  } catch (error) {
    if (error instanceof ApiError && error.status === 404) notFound();
    throw error;
  }
  if (state.kind === "unavailable") {
    return (
      <PageShell title="Advisor assistant">
        <Card>
          <p className="text-neutral-800">{ASSISTANT_UNAVAILABLE}</p>
        </Card>
      </PageShell>
    );
  }
  return (
    <PageShell title="Advisor assistant" description="Questions about your school." width="wide">
      <p>
        <Link href={ROUTES.advisors} className={`inline-flex min-h-12 items-center font-medium underline ${focusRing}`}>
          Back to Advisors
        </Link>
      </p>
      <AdvisorAssistantChat initial={state.snapshot} />
    </PageShell>
  );
}
