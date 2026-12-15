import Link from "next/link";
import { Card } from "@/components/ui";
import { focusRing } from "@/components/ui/focus-ring";
import type { AdvisorStatsReady } from "@/features/advisors/stats";
import { NO_PROJECT_DATA } from "@/features/advisors/components/student-detail";
import { ROUTES } from "@/lib/constants";

export const SCOPE_LABELS = {
  school: "All students at your school",
  caseload: "My caseload",
  roster: "Your roster",
} as const;

export const SCOPE_NOTES = {
  school:
    "Students at your school who agreed to the current terms and finished onboarding. A count can be one student. Each student on the inactive list is recorded, the same way as the student list.",
  caseload:
    "Students on your roster who are also in that school list. A count can be one student. Each student on the inactive list is recorded, the same way as the student list.",
  roster:
    "Students on your roster who chose to share their details with your school's advisors. This is not a list of the whole school. A count can be one student. Each student on the inactive list is recorded, the same way as the student list.",
} as const;

export const FILTER_HINT = "All students and My caseload above choose who these counts include. Anonymous feedback stays whole-school.";
export const FEEDBACK_NOTE =
  "Counted by category, only for employers that already cleared the three-student bar. No student name and no per-employer total.";
export const PROJECTS_NOTE = "Started means a project left draft, or it has a start date. On track counts active projects only. Too hard and too easy come from the latest check-in.";

function formatStatNumber(value: number): string {
  if (!Number.isFinite(value)) return "0";
  const rounded = Math.round(value * 10) / 10;
  return Number.isInteger(rounded) ? String(rounded) : rounded.toFixed(1);
}

function StatRow({ label, value }: { label: string; value: string }) {
  return (
    <div className="flex flex-wrap items-baseline justify-between gap-x-3 gap-y-1 border-t border-neutral-200 pt-2">
      <dt className="min-w-0 break-words text-neutral-800">{label}</dt>
      <dd className="font-semibold text-ink">{value}</dd>
    </div>
  );
}

/** P6 additions on the advisor stats screen. The page passes a cohort already limited to this school. */
export function AdvisorStatsCard({ stats }: { stats: AdvisorStatsReady }) {
  const students = `${stats.studentCount} ${stats.studentCount === 1 ? "student" : "students"}`;
  return (
    <Card>
      <h2 className="text-lg font-semibold">Group details</h2>
      <p className="mt-1 font-medium text-ink">{SCOPE_LABELS[stats.scope]}</p>
      <p className="mt-1 text-sm text-neutral-700">{SCOPE_NOTES[stats.scope]}</p>
      {stats.scope === "roster" ? null : <p className="mt-1 text-sm text-neutral-700">{FILTER_HINT}</p>}
      <p className="mt-2 text-sm text-neutral-700">{students}</p>

      <div className="mt-4">
        <h3 className="text-sm font-semibold text-ink">Chosen directions</h3>
        {stats.directions.length === 0 ? (
          <p className="mt-1 text-sm text-neutral-600">No chosen directions in this group yet.</p>
        ) : (
          <ul className="mt-2 grid gap-1">
            {stats.directions.map((row) => (
              <li key={row.label} className="flex flex-wrap items-baseline justify-between gap-x-3 gap-y-1 text-neutral-800">
                <span className="min-w-0 break-words">{row.label}</span>
                <span className="shrink-0 text-sm text-neutral-600">{row.students} {row.students === 1 ? "student" : "students"}</span>
              </li>
            ))}
          </ul>
        )}
        {stats.withoutDirection > 0 ? (
          <p className="mt-1 text-sm text-neutral-600">
            {stats.withoutDirection} {stats.withoutDirection === 1 ? "student has" : "students have"} not chosen a direction.
          </p>
        ) : null}
      </div>

      <div className="mt-4">
        <h3 className="text-sm font-semibold text-ink">Biggest skill gaps</h3>
        {stats.gaps === null ? (
          <p className="mt-1 text-neutral-800">{NO_PROJECT_DATA}</p>
        ) : stats.gaps.length === 0 ? (
          <p className="mt-1 text-sm text-neutral-600">No skill gaps in this group yet.</p>
        ) : (
          <ul className="mt-2 grid gap-3">
            {stats.gaps.map((group) => (
              <li key={group.occupationId}>
                <p className="break-words font-medium text-ink">{group.direction}</p>
                <ul className="mt-1 grid gap-1">
                  {group.skills.map((skill) => (
                    <li key={skill.skillId} className="flex flex-wrap items-baseline justify-between gap-x-3 gap-y-1 text-neutral-800">
                      <span className="min-w-0 break-words">{skill.name}</span>
                      <span className="text-sm text-neutral-600">
                        {skill.studentsWithGap} {skill.studentsWithGap === 1 ? "student" : "students"} · average gap {formatStatNumber(skill.avgGap)}
                      </span>
                    </li>
                  ))}
                </ul>
              </li>
            ))}
          </ul>
        )}
      </div>

      <div className="mt-4">
        <h3 className="text-sm font-semibold text-ink">Projects</h3>
        {stats.projects === null ? (
          <p className="mt-1 text-neutral-800">{NO_PROJECT_DATA}</p>
        ) : (
          <>
            <p className="mt-1 text-sm text-neutral-700">{PROJECTS_NOTE}</p>
            <dl className="mt-2 grid gap-2">
              <StatRow label="Started" value={String(stats.projects.started)} />
              <StatRow label="On track" value={String(stats.projects.onTrack)} />
              <StatRow label="Finished" value={String(stats.projects.finished)} />
              <StatRow label="Too hard on the last check-in" value={String(stats.projects.madeHarder)} />
              <StatRow label="Too easy on the last check-in" value={String(stats.projects.madeEasier)} />
              <StatRow
                label="Median planned hours per week"
                value={stats.projects.medianHoursPerWeek === null ? "No planned hours yet" : formatStatNumber(stats.projects.medianHoursPerWeek)}
              />
            </dl>
          </>
        )}
      </div>

      <div className="mt-4">
        <h3 className="text-sm font-semibold text-ink">Inactive for 30 days or more</h3>
        {stats.inactive.length === 0 ? (
          <p className="mt-1 text-sm text-neutral-600">No student has been inactive that long.</p>
        ) : (
          <ul className="mt-2 grid gap-1">
            {stats.inactive.map((student) => (
              <li key={student.id} className="flex flex-wrap items-baseline gap-x-3 gap-y-1">
                <Link
                  href={ROUTES.advisorStudent.replace("[id]", student.id)}
                  prefetch={false}
                  className={`inline-flex min-h-12 items-center break-all font-medium underline ${focusRing}`}
                >
                  {student.email}
                </Link>
                <span className="text-sm text-neutral-600">{student.days} days</span>
              </li>
            ))}
          </ul>
        )}
      </div>

      <div className="mt-4">
        <h3 className="text-sm font-semibold text-ink">Would you go back?</h3>
        {stats.wouldGoBack.length === 0 ? (
          <p className="mt-1 text-sm text-neutral-600">No co-op answers in this group yet.</p>
        ) : (
          <ul className="mt-2 grid gap-2">
            {stats.wouldGoBack.map((row) => (
              <li key={row.company} className="break-words text-neutral-800">
                {row.company}: {row.percentYes}% would go back ({row.yes} yes, {row.maybe} maybe, {row.no} no, {row.students}{" "}
                {row.students === 1 ? "student" : "students"})
              </li>
            ))}
          </ul>
        )}
      </div>

      {stats.feedback ? (
        <div className="mt-4">
          <h3 className="text-sm font-semibold text-ink">Anonymous feedback</h3>
          <p className="mt-1 text-sm text-neutral-700">{FEEDBACK_NOTE}</p>
          <ul className="mt-2 grid gap-1">
            {stats.feedback.map((row) => (
              <li key={row.label} className="flex flex-wrap items-baseline justify-between gap-x-3 gap-y-1 text-neutral-800">
                <span>{row.label}</span>
                <span className="font-semibold text-ink">{row.count}</span>
              </li>
            ))}
          </ul>
          {stats.feedback.every((row) => row.count === 0) ? (
            <p className="mt-1 text-sm text-neutral-600">No anonymous feedback has cleared the three-student bar yet.</p>
          ) : null}
        </div>
      ) : null}
    </Card>
  );
}
