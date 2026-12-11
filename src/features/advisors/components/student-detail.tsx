import { Card } from "@/components/ui";
import { focusRing } from "@/components/ui/focus-ring";
import type { ProjectWithChat, StudentAction, StudentDetail } from "@/features/advisors/access";

const WOULD_RETURN: Record<string, string> = { yes: "Yes", maybe: "Maybe", no: "No" };

export const LOGGED_NOTE = "This view was added to the student's log with your name and the date.";
export const NO_PROJECT_DATA = "No project data yet.";
export const NO_SKILL_RATINGS = "No skill ratings yet.";
export const NO_CHAT = "No project-helper messages.";

const STATUS: Record<ProjectWithChat["status"], string> = { draft: "Draft", active: "Active", done: "Finished" };
const DIFFICULTY: Record<NonNullable<ProjectWithChat["lastDifficulty"]>, string> = {
  too_easy: "Too easy",
  about_right: "About right",
  too_hard: "Too hard",
};

function dateOnly(value: string | null): string | null {
  if (!value) return null;
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? null : date.toLocaleDateString("en-US", { dateStyle: "medium", timeZone: "America/New_York" });
}

function SkillsCard({ skills }: { skills: StudentAction["skills"] }) {
  const ranked = [...skills.skills].sort((left, right) => right.gap - left.gap || left.name.localeCompare(right.name));
  return (
    <Card>
      <h2 className="text-lg font-semibold">Skill ratings and gaps</h2>
      {ranked.length === 0 ? (
        <p className="mt-1 text-neutral-800">{NO_SKILL_RATINGS}</p>
      ) : (
        <ul className="mt-2 grid gap-2">
          {ranked.map((skill) => (
            <li key={skill.skillId} className="border-t border-neutral-200 pt-2 text-neutral-800">
              <p className="font-medium text-ink break-words">{skill.name}</p>
              <p className="text-sm">
                Rating {skill.rating ?? "not rated"} · Target {skill.targetLevel} · Importance {skill.importance} · Gap {skill.gap}
                {skill.source === "project" ? " · Raised by a finished project" : ""}
              </p>
            </li>
          ))}
        </ul>
      )}
    </Card>
  );
}

function ProjectCard({ project }: { project: ProjectWithChat }) {
  const started = dateOnly(project.startedAt);
  const completed = dateOnly(project.completedAt);
  return (
    <li className="rounded-xl border border-neutral-200 p-3 text-neutral-800">
      <p className="font-medium text-ink break-words">{project.title}</p>
      <p className="text-sm">
        {STATUS[project.status]}
        {project.currentWeek != null && project.totalWeeks != null ? ` · Week ${project.currentWeek} of ${project.totalWeeks}` : ""}
        {` · ${project.tasksDone} of ${project.tasksTotal} tasks done · ${project.onTrack ? "On track" : "Behind"}`}
      </p>
      <p className="text-sm">
        Last check-in: {project.lastDifficulty ? DIFFICULTY[project.lastDifficulty] : "None yet"} · Schedule changes accepted: {project.adjustments}
      </p>
      <p className="text-sm">
        {project.hoursPerWeek != null ? `${project.hoursPerWeek} hours a week` : "Hours not set"}
        {project.budgetUsd != null ? ` · Budget $${project.budgetUsd}` : ""}
        {started ? ` · Started ${started}` : ""}
        {completed ? ` · Finished ${completed}` : ""}
      </p>
      {project.targetSkills.length > 0 ? (
        <p className="text-sm break-words">Skills: {project.targetSkills.map((skill) => skill.name).join(", ")}</p>
      ) : null}
      {project.resumeBullets && project.resumeBullets.length > 0 ? (
        <div className="mt-2">
          <h3 className="text-sm font-semibold text-ink">Resume bullets</h3>
          <ul className="mt-1 list-disc pl-5 text-sm">
            {project.resumeBullets.map((bullet, index) => (
              <li key={index} className="whitespace-pre-line break-words">{bullet}</li>
            ))}
          </ul>
        </div>
      ) : null}
      <details className="mt-2">
        <summary className={`inline-flex min-h-12 cursor-pointer items-center text-sm font-medium underline ${focusRing}`}>
          Project-helper chat ({project.chat.length} messages)
        </summary>
        {project.chat.length === 0 ? (
          <p className="text-sm">{NO_CHAT}</p>
        ) : (
          <ol className="mt-1 grid gap-2">
            {project.chat.map((message, index) => (
              <li key={index} className="text-sm">
                <p className="font-medium text-ink">{message.role === "user" ? "Student" : "Project helper"}</p>
                <p className="whitespace-pre-line break-words">{message.content}</p>
              </li>
            ))}
          </ol>
        )}
      </details>
    </li>
  );
}

/** What an advisor sees: ADVISOR_FIELDS, plus the Action sections with full access (P5). */
export function StudentDetailView({ detail }: { detail: StudentDetail }) {
  return (
    <div className="grid gap-4">
      <p className="text-sm text-neutral-700">{LOGGED_NOTE}</p>
      <Card>
        <h2 className="text-lg font-semibold">Profile</h2>
        <dl className="mt-2 grid gap-1 text-neutral-800">
          <div><dt className="inline font-medium">Email: </dt><dd className="inline break-all">{detail.email}</dd></div>
          <div><dt className="inline font-medium">Major: </dt><dd className="inline">{detail.major ?? "Not set"}</dd></div>
          <div><dt className="inline font-medium">Year: </dt><dd className="inline">{detail.year ?? "Not set"}</dd></div>
          <div><dt className="inline font-medium">Goal: </dt><dd className="inline">{detail.goal ?? "Not set"}</dd></div>
          <div><dt className="inline font-medium">Chosen direction: </dt><dd className="inline">{detail.direction ?? "None chosen"}</dd></div>
        </dl>
      </Card>
      <Card>
        <h2 className="text-lg font-semibold">Work-style card</h2>
        {detail.archetype ? (
          <>
            <p className="mt-1 font-serif text-2xl leading-tight text-ink">{detail.archetype.name}</p>
            <p className="mt-1 text-neutral-800">{detail.archetype.description}</p>
            <ul className="mt-2 list-disc pl-5 text-neutral-800">
              {detail.archetype.traits.map((trait) => (
                <li key={trait}>{trait}</li>
              ))}
            </ul>
          </>
        ) : (
          <p className="mt-1 text-neutral-800">The student hasn&apos;t taken the quiz.</p>
        )}
      </Card>
      <Card>
        <h2 className="text-lg font-semibold">Co-ops and reviews</h2>
        {detail.coops.length === 0 ? <p className="mt-1 text-neutral-800">No co-ops logged.</p> : null}
        <ul className="mt-2 grid gap-3">
          {detail.coops.map((coop) => (
            <li key={coop.rotationNumber} className="rounded-xl border border-neutral-200 p-3 text-neutral-800">
              <p className="font-medium text-ink break-words">
                {coop.rotationNumber}. {coop.employer}: {coop.roleTitle}
              </p>
              <p className="text-sm">{coop.roleType} · {coop.term} · Would go back: {WOULD_RETURN[coop.wouldReturn] ?? coop.wouldReturn}</p>
              {coop.ratings ? (
                <p className="text-sm">
                  Enjoyment {coop.ratings.enjoyment} · Learning {coop.ratings.learning} · Mentorship {coop.ratings.mentorship} · Clarity {coop.ratings.clarityGained} (out of 5)
                </p>
              ) : (
                <p className="text-sm">No review yet.</p>
              )}
              {coop.sharedNote ? <p className="mt-1 whitespace-pre-line break-words text-sm">&ldquo;{coop.sharedNote}&rdquo;</p> : null}
            </li>
          ))}
        </ul>
      </Card>
      {detail.action ? (
        <>
          <SkillsCard skills={detail.action.skills} />
          <Card>
            <h2 className="text-lg font-semibold">Projects</h2>
            {detail.action.projects.length === 0 ? (
              <p className="mt-1 text-neutral-800">{NO_PROJECT_DATA}</p>
            ) : (
              <ul className="mt-2 grid gap-3">
                {detail.action.projects.map((project) => (
                  <ProjectCard key={project.planId} project={project} />
                ))}
              </ul>
            )}
          </Card>
        </>
      ) : null}
    </div>
  );
}
