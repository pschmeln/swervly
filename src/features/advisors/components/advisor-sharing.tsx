import { Card } from "@/components/ui";
import type { StudentAdvisorState } from "@/features/advisors/access";
import { ADVISOR_FIELDS } from "@/features/advisors/consent";
import { ADVISOR_ACCESS_LINE } from "@/features/privacy/terms-copy";

const FIELD_LABEL = new Map<string, string>(ADVISOR_FIELDS.map((field) => [field.id, field.label.split(":")[0]!]));

export const NO_VIEWS = "No advisor has opened your details.";

/**
 * Settings card. Since privacy version 5 (P3) there is no opt-in toggle, only a one-line notice
 * that matches the terms, the school's approved advisors, and the log of every advisor view.
 */
export function AdvisorSharing({ state }: { state: StudentAdvisorState }) {
  const school = state.school;
  return (
    <Card>
      <h2 className="text-lg font-semibold" id="advisors">Your school&apos;s advisors</h2>
      <p className="mt-2 text-neutral-800">{ADVISOR_ACCESS_LINE}</p>
      {school ? (
        <p className="mt-2 text-sm text-neutral-700">
          <span className="font-medium">{school.name}.</span>{" "}
          {state.advisorNames.length === 0
            ? "No advisor at your school is approved yet."
            : `Approved advisors at your school: ${state.advisorNames.join(", ")}.`}
        </p>
      ) : (
        <p className="mt-2 text-sm text-neutral-700">Your school isn&apos;t set up for advisors on Swervly yet.</p>
      )}
      <div className="mt-4">
        <h3 className="text-sm font-semibold text-ink">Who opened your details</h3>
        {state.log.length === 0 ? (
          <p className="mt-1 text-sm text-neutral-700">{NO_VIEWS}</p>
        ) : (
          <ul className="mt-2 grid gap-2">
            {state.log.map((entry, index) => (
              <li key={`${entry.viewedAt.toISOString()}-${index}`} className="rounded-xl border border-neutral-200 p-3 text-sm text-neutral-800">
                <p className="font-medium text-ink break-words">
                  {entry.advisorName} · {entry.schoolName}
                </p>
                <p>{entry.viewedAt.toLocaleString("en-US", { dateStyle: "medium", timeStyle: "short", timeZone: "America/New_York" })}</p>
                <p className="text-neutral-700">Saw: {entry.fields.map((field) => FIELD_LABEL.get(field) ?? field).join(", ")}</p>
              </li>
            ))}
          </ul>
        )}
      </div>
    </Card>
  );
}
