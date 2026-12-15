import { notFound } from "next/navigation";
import { Button, Card, Field, PageShell, Select, TextInput } from "@/components/ui";
import { FeedbackCsvButton } from "@/features/action/founder-feedback-ui";
import { listFounderFeedback, type FeedbackFilters } from "@/features/action/founder-feedback";
import { requireUser } from "@/lib/auth";
import { ROUTES } from "@/lib/constants";
import { isFounderEmail } from "@/lib/founders";

export const metadata = { title: "Service feedback" };

function one(value: string | string[] | undefined): string | undefined {
  const text = Array.isArray(value) ? value[0] : value;
  return text?.trim() || undefined;
}

function dayParam(value: string | string[] | undefined): string | undefined {
  const text = one(value);
  return text && /^\d{4}-\d{2}-\d{2}$/.test(text) ? text : undefined;
}

export default async function FoundersFeedbackPage({
  searchParams,
}: {
  searchParams: Promise<{ occupation?: string | string[]; from?: string | string[]; to?: string | string[] }>;
}) {
  const user = await requireUser();
  if (!isFounderEmail(user.email)) notFound();

  const params = await searchParams;
  const filters: FeedbackFilters = {
    occupationId: one(params.occupation),
    from: dayParam(params.from),
    to: dayParam(params.to),
  };
  const report = await listFounderFeedback(filters);

  return (
    <PageShell title="Service feedback" description="What students said after finishing a project." width="wide">
      <p className="text-sm text-ink-2">
        {report.average == null ? "No ratings yet." : `Average rating: ${report.average.toFixed(1)}`}
      </p>
      <Card>
        <form method="get" action={ROUTES.foundersFeedback} className="grid min-w-0 gap-3">
          <Field label="Occupation" htmlFor="feedback-occupation">
            <Select
              id="feedback-occupation"
              name="occupation"
              defaultValue={filters.occupationId ?? ""}
              options={[
                { value: "", label: "All occupations" },
                ...report.occupations.map((item) => ({ value: item.id, label: item.title })),
              ]}
            />
          </Field>
          <Field label="From" htmlFor="feedback-from">
            <TextInput id="feedback-from" name="from" type="date" defaultValue={filters.from ?? ""} />
          </Field>
          <Field label="To" htmlFor="feedback-to">
            <TextInput id="feedback-to" name="to" type="date" defaultValue={filters.to ?? ""} />
          </Field>
          <Button type="submit" className="w-full sm:w-auto">
            Apply filters
          </Button>
        </form>
      </Card>
      <FeedbackCsvButton filters={filters} />
      {report.rows.length === 0 ? (
        <p className="text-ink">No feedback yet.</p>
      ) : (
        <ul className="grid min-w-0 gap-3">
          {report.rows.map((row) => (
            <li key={row.id} className="min-w-0">
              <Card>
                <p className="text-sm font-semibold text-ink">Rating {row.rating}</p>
                <p className="break-words text-ink">{row.occupation}</p>
                <p className="text-sm text-ink-2">{row.date}</p>
                <p className="mt-2 break-words text-ink">
                  <span className="font-semibold">What worked? </span>
                  {row.worked || "—"}
                </p>
                <p className="break-words text-ink">
                  <span className="font-semibold">What should we change? </span>
                  {row.change || "—"}
                </p>
                <p className="text-sm text-ink-2">{row.okToContact ? "OK to contact" : "Do not contact"}</p>
              </Card>
            </li>
          ))}
        </ul>
      )}
    </PageShell>
  );
}
