import Link from "next/link";
import { Card } from "@/components/ui";
import { focusRing } from "@/components/ui/focus-ring";
import { ROUTES } from "@/lib/constants";
import type { StudentListPage } from "@/features/advisors/access";
import type { AdvisorStatsView } from "@/features/advisors/stats";
import type { AdvisorDashboard, GroupStats, SafeCount } from "@/features/advisors/roster";
import { NO_CASELOAD_STUDENTS } from "@/features/advisors/copy";
import { AdvisorStatsCard } from "./advisor-stats";
import { RosterManager } from "./roster-manager";

export const FEWER_THAN_TWO = "Fewer than 2";
export const ROSTER_STATS_NOTE =
  "Counts only students on your roster who chose to share their details with your school's advisors. Anything from fewer than 2 students is hidden.";
export const SCHOOL_STATS_NOTE =
  "Every student who signed up with your school's email domains, whether or not they're on your roster. Anything from fewer than 2 students is hidden.";
export const STUDENTS_NOTE =
  "Roster students who chose to share their details with your school's advisors. Opening one is shown to that student, with your name and the date.";
export const NO_STUDENTS = "No student on your roster is sharing with your school's advisors yet.";
export const ROSTER_OFF = "Roster upload isn't turned on yet. The founders need to finish setting it up.";
export const LIST_NOTE =
  "Students who signed up with your school's email and agreed to the current terms. Each student's log shows that their email appeared in your list (once a day at most). Opening a student is logged every time.";
export const NO_SCHOOL_STUDENTS = "No students to show here yet.";
export const CASELOAD_OFF = "My caseload needs the roster, which isn't turned on yet.";

const linkClass = `inline-flex min-h-12 items-center font-medium underline ${focusRing}`;

function listHref(caseload: boolean, page: number): string {
  const params = new URLSearchParams();
  if (caseload) params.set("caseload", "1");
  if (page > 1) params.set("page", String(page));
  const query = params.toString();
  return query ? `${ROUTES.advisors}?${query}` : ROUTES.advisors;
}

/** Full access (P5): one page of 100, email plus a caseload marker. Plain links, never prefetched. */
function SchoolStudentList({ list }: { list: StudentListPage }) {
  return (
    <Card>
      <h2 className="text-lg font-semibold">Students at your school</h2>
      <p className="mt-1 text-sm text-neutral-700">{LIST_NOTE}</p>
      <nav aria-label="Which students" className="mt-2 flex flex-wrap gap-x-4">
        {[
          { label: "All students", caseload: false },
          { label: "My caseload", caseload: true },
        ].map((tab) =>
          tab.caseload === list.caseload ? (
            <span key={tab.label} aria-current="page" className="inline-flex min-h-12 items-center font-semibold text-ink">
              {tab.label}
            </span>
          ) : (
            <Link key={tab.label} href={listHref(tab.caseload, 1)} prefetch={false} className={linkClass}>
              {tab.label}
            </Link>
          ),
        )}
      </nav>
      {list.caseload && !list.caseloadAvailable ? (
        <p className="mt-3 text-neutral-800">{CASELOAD_OFF}</p>
      ) : list.rows.length === 0 ? (
        <p className="mt-3 text-neutral-800">{list.caseload ? NO_CASELOAD_STUDENTS : NO_SCHOOL_STUDENTS}</p>
      ) : (
        <ul className="mt-2 grid gap-1">
          {list.rows.map((student) => (
            <li key={student.id} className="flex flex-wrap items-center gap-x-2">
              <Link href={ROUTES.advisorStudent.replace("[id]", student.id)} prefetch={false} className={`${linkClass} break-all`}>
                {student.email}
              </Link>
              {!list.caseload && student.onCaseload ? <span className="text-sm text-neutral-600">My caseload</span> : null}
            </li>
          ))}
        </ul>
      )}
      {list.page > 1 || list.hasNext ? (
        <nav aria-label="Pages" className="mt-3 flex flex-wrap items-center gap-x-4">
          {list.page > 1 ? (
            <Link href={listHref(list.caseload, list.page - 1)} prefetch={false} className={linkClass}>
              Previous
            </Link>
          ) : null}
          <span className="text-sm text-neutral-700">Page {list.page}</span>
          {list.hasNext ? (
            <Link href={listHref(list.caseload, list.page + 1)} prefetch={false} className={linkClass}>
              Next
            </Link>
          ) : null}
        </nav>
      ) : null}
    </Card>
  );
}

function show(value: SafeCount): string {
  return value === null ? FEWER_THAN_TWO : String(value);
}

function StatsBlock({ title, note, stats, studentsLabel }: { title: string; note: string; stats: GroupStats; studentsLabel: string }) {
  const rows: [string, SafeCount][] = [
    [studentsLabel, stats.students],
    ["Finished onboarding", stats.onboarded],
    ["Took the work-style quiz", stats.quizDone],
    ["Logged a co-op review", stats.reviewed],
  ];
  return (
    <Card>
      <h2 className="text-lg font-semibold">{title}</h2>
      <p className="mt-1 text-sm text-neutral-700">{note}</p>
      <dl className="mt-3 grid gap-2">
        {rows.map(([label, value]) => (
          <div key={label} className="flex items-baseline justify-between gap-3 border-t border-neutral-200 pt-2">
            <dt className="text-neutral-800">{label}</dt>
            <dd className="font-semibold text-ink">{show(value)}</dd>
          </div>
        ))}
      </dl>
      <RankedList title="Top chosen directions" items={stats.topDirections} />
      <RankedList title="Top companies reviewed" items={stats.topCompanies} />
    </Card>
  );
}

function RankedList({ title, items }: { title: string; items: GroupStats["topDirections"] }) {
  return (
    <div className="mt-4">
      <h3 className="text-sm font-semibold text-ink">{title}</h3>
      {items.length === 0 ? (
        <p className="mt-1 text-sm text-neutral-600">None shared by 2 or more students yet.</p>
      ) : (
        <ol className="mt-2 grid gap-1">
          {items.map((item) => (
            <li key={item.label} className="flex items-baseline justify-between gap-3 text-neutral-800">
              <span className="break-words">{item.label}</span>
              <span className="shrink-0 text-sm text-neutral-600">{item.students} students</span>
            </li>
          ))}
        </ol>
      )}
    </div>
  );
}

/** An approved advisor's page: roster, the P5 student list, P6 group details, and the original totals. */
export function AdvisorDashboardView({ dashboard, stats = null }: { dashboard: AdvisorDashboard; stats?: AdvisorStatsView | null }) {
  return (
    <div className="grid gap-4">
      <Card>
        <h2 className="text-lg font-semibold">Your roster</h2>
        {dashboard.rosterEnabled ? <RosterManager rosterSize={dashboard.rosterSize} /> : <p className="mt-2 text-neutral-800">{ROSTER_OFF}</p>}
      </Card>
      {dashboard.studentList ? <SchoolStudentList list={dashboard.studentList} /> : (
      <Card>
        <h2 className="text-lg font-semibold">Students sharing with you</h2>
        <p className="mt-1 text-sm text-neutral-700">{STUDENTS_NOTE}</p>
        {dashboard.students.length === 0 ? (
          <p className="mt-3 text-neutral-800">{NO_STUDENTS}</p>
        ) : (
          <ul className="mt-3 grid gap-1">
            {dashboard.students.map((student) => (
              <li key={student.id}>
                <Link href={ROUTES.advisorStudent.replace("[id]", student.id)} prefetch={false} className={`inline-flex min-h-12 items-center break-all font-medium underline ${focusRing}`}>
                  {student.email}
                </Link>
              </li>
            ))}
          </ul>
        )}
      </Card>
      )}
      {stats ? (
        stats.available ? (
          <AdvisorStatsCard stats={stats} />
        ) : (
          <Card>
            <h2 className="text-lg font-semibold">Group details</h2>
            <p className="mt-2 text-neutral-800">{stats.reason === "caseload" ? CASELOAD_OFF : ROSTER_OFF}</p>
          </Card>
        )
      ) : null}
      <StatsBlock title="Your roster" note={ROSTER_STATS_NOTE} stats={dashboard.roster} studentsLabel="Sharing with your school's advisors" />
      <StatsBlock title="Your whole school" note={SCHOOL_STATS_NOTE} stats={dashboard.school} studentsLabel="Signed up" />
    </div>
  );
}
