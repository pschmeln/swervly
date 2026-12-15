"use client";

import { useState } from "react";
import { Button, Card, Checkbox, ErrorNote, Field, Textarea, TextInput } from "@/components/ui";
import { dueCheckinWeek } from "@/features/action/adjust";
import { ADVISOR_VISIBILITY_NOTICE } from "@/features/advisors/notice";
import {
  REPLAN_CAP_MESSAGE,
  type Difficulty,
  type Offer,
  type ReplanPreview,
  type WeeklyPlanView,
  type WeeklyTaskView,
  type WeeklyWeekView,
} from "@/features/action/weekly-types";
import { ROUTES } from "@/lib/constants";

const OFFER_LABEL: Record<Offer, string> = {
  add_more: "Add more",
  lighten: "Lighten",
  catch_up: "Catch up",
  finish_early: "Finish early",
};

const DIFFICULTIES: { value: Difficulty; label: string }[] = [
  { value: "too_easy", label: "Too easy" },
  { value: "about_right", label: "About right" },
  { value: "too_hard", label: "Too hard" },
];

async function readJson(response: Response): Promise<unknown> {
  let payload: unknown = null;
  try {
    payload = await response.json();
  } catch {
    payload = null;
  }
  if (response.ok && payload && typeof payload === "object" && "ok" in payload && payload.ok === true && "data" in payload) {
    return payload.data;
  }
  const message =
    payload &&
    typeof payload === "object" &&
    "error" in payload &&
    payload.error &&
    typeof payload.error === "object" &&
    "message" in payload.error &&
    typeof payload.error.message === "string"
      ? payload.error.message
      : "Something went wrong. Try again.";
  throw new Error(message);
}

async function postJson(url: string, body: unknown): Promise<unknown> {
  const response = await fetch(url, {
    method: "POST",
    headers: { accept: "application/json", "content-type": "application/json" },
    body: JSON.stringify(body),
  });
  return readJson(response);
}

function isView(value: unknown): value is WeeklyPlanView {
  return Boolean(value && typeof value === "object" && "planId" in value && "weeks" in value);
}

function isPreview(value: unknown): value is ReplanPreview {
  return Boolean(value && typeof value === "object" && "before" in value && "after" in value && "proposal" in value);
}

function WeekTasks({
  week,
  pending,
  onToggle,
}: {
  week: WeeklyWeekView;
  pending: boolean;
  onToggle: (task: WeeklyTaskView) => void;
}) {
  return (
    <ul className="mt-2 grid gap-1">
      {week.tasks.map((task) => (
        <li key={task.id} className="min-w-0">
          <Checkbox
            id={`task-${task.id}`}
            label={`${task.title} (${task.hours} h)`}
            checked={task.status === "done"}
            disabled={pending}
            onChange={() => onToggle(task)}
          />
          {task.kind === "stretch" ? <p className="break-words pl-8 text-sm font-semibold text-ink-2">Stretch</p> : null}
        </li>
      ))}
    </ul>
  );
}

function WeekBlock({
  week,
  open,
  pending,
  onToggle,
}: {
  week: WeeklyWeekView;
  open: boolean;
  pending: boolean;
  onToggle: (task: WeeklyTaskView) => void;
}) {
  if (open) {
    return (
      <section className="min-w-0" aria-labelledby={`week-${week.weekNumber}-heading`}>
        <h3 id={`week-${week.weekNumber}-heading`} className="break-words text-base font-semibold text-ink">
          This week: {week.goal}
        </h3>
        <WeekTasks week={week} pending={pending} onToggle={onToggle} />
      </section>
    );
  }
  return (
    <details className="min-w-0 rounded-2xl border border-neutral-200 bg-white px-4 py-2">
      <summary className="flex min-h-12 cursor-pointer items-center break-words font-semibold text-ink">
        Week {week.weekNumber}: {week.goal}
      </summary>
      <WeekTasks week={week} pending={pending} onToggle={onToggle} />
    </details>
  );
}

function Compare({ weeks }: { weeks: WeeklyWeekView[] }) {
  return (
    <ol className="grid gap-3">
      {weeks.map((week) => (
        <li key={week.weekNumber} className="min-w-0">
          <p className="break-words font-semibold text-ink">
            Week {week.weekNumber}: {week.goal}
          </p>
          <ul className="mt-1 grid gap-1">
            {week.tasks.map((task) => (
              <li key={task.id} className="break-words text-sm text-ink">
                {task.title}
                {task.kind === "stretch" ? " (Stretch)" : ""} ({task.hours} h)
              </li>
            ))}
          </ul>
        </li>
      ))}
    </ol>
  );
}

export function WeeklyPlan({ initial }: { initial: WeeklyPlanView }) {
  const [view, setView] = useState(initial);
  const [preview, setPreview] = useState<ReplanPreview | null>(null);
  const [difficulty, setDifficulty] = useState<Difficulty | null>(null);
  const [hoursSpent, setHoursSpent] = useState("");
  const [note, setNote] = useState("");
  const [timeHours, setTimeHours] = useState(String(initial.hoursPerWeek));
  const [timeWeeks, setTimeWeeks] = useState(String(initial.totalWeeks));
  const [timeBudget, setTimeBudget] = useState(String(initial.budgetUsd));
  const [draft, setDraft] = useState("");
  const [reply, setReply] = useState("");
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const current = view.weeks.find((week) => week.weekNumber === view.currentWeek) ?? view.weeks[0];
  const done = current ? current.tasks.filter((task) => task.status === "done").length : 0;
  const total = current?.tasks.length ?? 0;
  const percent = total === 0 ? 0 : Math.round((done / total) * 100);

  async function run(task: () => Promise<void>) {
    if (pending) return;
    setPending(true);
    setError(null);
    try {
      await task();
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : "Something went wrong. Try again.");
    } finally {
      setPending(false);
    }
  }

  function toggle(task: WeeklyTaskView) {
    void run(async () => {
      const status: "todo" | "done" = task.status === "done" ? "todo" : "done";
      await postJson(ROUTES.actionTask.replace("[id]", task.id), { status });
      setView((currentView) => {
        const weeks = currentView.weeks.map((week) => ({
          ...week,
          tasks: week.tasks.map((item): WeeklyTaskView => (item.id === task.id ? { ...item, status } : item)),
        }));
        const pace = weeks.flatMap((week) => week.tasks.map((item) => ({ weekNumber: week.weekNumber, status: item.status })));
        return { ...currentView, weeks, dueCheckin: dueCheckinWeek(pace, currentView.checkedInWeeks, currentView.currentWeek) };
      });
      setPreview(null);
    });
  }

  return (
    <div className="grid min-w-0 gap-4">
      <Card>
        <div className="grid min-w-0 gap-4">
          <div className="min-w-0">
            <h2 className="break-words font-serif text-2xl text-ink">{view.title}</h2>
            <p className="mt-1 text-sm text-ink-2">
              Week {view.currentWeek} of {view.totalWeeks} · {view.hoursPerWeek} h a week · ${view.budgetUsd} budget
            </p>
          </div>
          {view.safetyNote ? <p className="break-words text-sm text-ink-2">{view.safetyNote}</p> : null}
          <div>
            <div
              role="progressbar"
              aria-label="This week's progress"
              aria-valuemin={0}
              aria-valuemax={total}
              aria-valuenow={done}
              className="h-2 overflow-hidden rounded-full bg-neutral-200"
            >
              <div className="h-full bg-ink" style={{ width: `${percent}%` }} />
            </div>
            <p className="mt-2 text-sm text-ink-2">
              {done} of {total} tasks checked
            </p>
          </div>
          {view.weeks.map((week) => (
            <WeekBlock key={week.weekNumber} week={week} open={week.weekNumber === view.currentWeek} pending={pending} onToggle={toggle} />
          ))}

          {view.dueCheckin != null ? (
            <form
              className="grid min-w-0 gap-3"
              onSubmit={(event) => {
                event.preventDefault();
                void run(async () => {
                  if (!difficulty) throw new Error("Choose how the week felt.");
                  const hours = Number(hoursSpent);
                  if (!Number.isFinite(hours)) throw new Error("Enter the hours you spent.");
                  const data = await postJson(ROUTES.actionProjectCheckin, {
                    planId: view.planId,
                    weekNumber: view.dueCheckin,
                    difficulty,
                    hoursSpent: hours,
                    ...(note.trim() ? { note: note.trim() } : {}),
                  });
                  if (!isView(data)) throw new Error("Something went wrong. Try again.");
                  setView(data);
                  setDifficulty(null);
                  setHoursSpent("");
                  setNote("");
                  setPreview(null);
                });
              }}
            >
              <h3 className="text-base font-semibold text-ink">How did week {view.dueCheckin} feel?</h3>
              <div className="flex flex-col gap-2 sm:flex-row sm:flex-wrap">
                {DIFFICULTIES.map((item) => (
                  <Button
                    key={item.value}
                    type="button"
                    variant={difficulty === item.value ? "primary" : "secondary"}
                    className="w-full sm:w-auto"
                    aria-pressed={difficulty === item.value}
                    disabled={pending}
                    onClick={() => setDifficulty(item.value)}
                  >
                    {item.label}
                  </Button>
                ))}
              </div>
              <Field label="Hours actually spent" htmlFor="checkin-hours">
                <TextInput
                  id="checkin-hours"
                  inputMode="decimal"
                  value={hoursSpent}
                  onChange={(event) => setHoursSpent(event.target.value)}
                />
              </Field>
              <Field label="Note, optional" htmlFor="checkin-note">
                <Textarea id="checkin-note" value={note} onChange={(event) => setNote(event.target.value)} />
              </Field>
              <Button type="submit" className="w-full sm:w-auto" disabled={pending}>
                Save check-in
              </Button>
            </form>
          ) : null}

          {view.capReached ? <p className="text-sm text-ink-2">{REPLAN_CAP_MESSAGE}</p> : null}

          {view.dueCheckin == null && !view.capReached && view.offers.length > 0 ? (
            <div className="grid gap-2">
              <h3 className="text-base font-semibold text-ink">A schedule change is available</h3>
              <div className="flex flex-col gap-2 sm:flex-row sm:flex-wrap">
                {view.offers.map((offer) => (
                  <Button
                    key={offer}
                    type="button"
                    variant="secondary"
                    className="w-full sm:w-auto"
                    disabled={pending}
                    onClick={() =>
                      void run(async () => {
                        const data = await postJson(ROUTES.actionProjectReplan, { planId: view.planId, offer });
                        if (!isPreview(data)) throw new Error("Something went wrong. Try again.");
                        setPreview(data);
                      })
                    }
                  >
                    {OFFER_LABEL[offer]}
                  </Button>
                ))}
              </div>
            </div>
          ) : null}

          {preview ? (
            <div className="grid min-w-0 gap-4">
              <div className="grid min-w-0 gap-4 sm:grid-cols-2">
                <div className="min-w-0">
                  <h3 className="text-base font-semibold text-ink">Before</h3>
                  <Compare weeks={preview.before} />
                </div>
                <div className="min-w-0">
                  <h3 className="text-base font-semibold text-ink">After</h3>
                  <Compare weeks={preview.after} />
                </div>
              </div>
              <div className="flex flex-col gap-2 sm:flex-row">
                <Button
                  type="button"
                  className="w-full sm:w-auto"
                  disabled={pending}
                  onClick={() =>
                    void run(async () => {
                      const data = await postJson(ROUTES.actionProjectReplanAccept, {
                        planId: view.planId,
                        ...preview.proposal,
                      });
                      if (!isView(data)) throw new Error("Something went wrong. Try again.");
                      setView(data);
                      setPreview(null);
                    })
                  }
                >
                  Accept
                </Button>
                <Button type="button" variant="secondary" className="w-full sm:w-auto" disabled={pending} onClick={() => setPreview(null)}>
                  Keep my plan
                </Button>
              </div>
            </div>
          ) : null}

          {!view.capReached ? (
            <details className="min-w-0">
              <summary className="flex min-h-12 cursor-pointer items-center font-semibold text-ink">Change my timeframe</summary>
              <form
                className="grid gap-3 pt-2"
                onSubmit={(event) => {
                  event.preventDefault();
                  void run(async () => {
                    const data = await postJson(ROUTES.actionProjectReplan, {
                      planId: view.planId,
                      offer: "timeframe",
                      hoursPerWeek: Number(timeHours),
                      totalWeeks: Number(timeWeeks),
                      budgetUsd: Number(timeBudget),
                    });
                    if (!isPreview(data)) throw new Error("Something went wrong. Try again.");
                    setPreview(data);
                  });
                }}
              >
                <Field label="Hours per week" htmlFor="time-hours">
                  <TextInput id="time-hours" inputMode="numeric" value={timeHours} onChange={(event) => setTimeHours(event.target.value)} />
                </Field>
                <Field label="Weeks" htmlFor="time-weeks">
                  <TextInput id="time-weeks" inputMode="numeric" value={timeWeeks} onChange={(event) => setTimeWeeks(event.target.value)} />
                </Field>
                <Field label="Budget in dollars" htmlFor="time-budget">
                  <TextInput id="time-budget" inputMode="numeric" value={timeBudget} onChange={(event) => setTimeBudget(event.target.value)} />
                </Field>
                <Button type="submit" variant="secondary" className="w-full sm:w-auto" disabled={pending}>
                  Preview the new timeframe
                </Button>
              </form>
            </details>
          ) : null}

          {error ? <ErrorNote>{error}</ErrorNote> : null}
        </div>
      </Card>

      <Card>
        <div className="grid min-w-0 gap-3">
          <h2 className="text-lg font-semibold text-ink">Project helper</h2>
          <p className="text-sm text-ink-2">Ask for a next step. This coach will not write the finished deliverable for you.</p>
          <div className="grid max-h-80 gap-3 overflow-y-auto" aria-live="polite">
            {view.messages.map((message) => (
              <p key={message.id} className="break-words text-sm text-ink">
                <span className="font-semibold">{message.role === "user" ? "You" : "Helper"}: </span>
                {message.content}
              </p>
            ))}
            {reply ? (
              <p className="break-words text-sm text-ink">
                <span className="font-semibold">Helper: </span>
                {reply}
              </p>
            ) : null}
          </div>
          <p className="text-sm font-semibold text-ink">{ADVISOR_VISIBILITY_NOTICE}</p>
          <form
            className="grid gap-3"
            onSubmit={(event) => {
              event.preventDefault();
              const content = draft.trim();
              if (!content) return;
              void run(async () => {
                setReply("");
                const response = await fetch(ROUTES.actionProjectChat, {
                  method: "POST",
                  headers: { accept: "text/plain, application/json", "content-type": "application/json" },
                  body: JSON.stringify({ planId: view.planId, content }),
                });
                if (!response.ok) {
                  await readJson(response);
                  return;
                }
                const text = (await response.text()).trim();
                setDraft("");
                setReply("");
                setView((currentView) => ({
                  ...currentView,
                  messages: [
                    ...currentView.messages,
                    { id: `local-user-${currentView.messages.length}`, role: "user", content },
                    ...(text ? [{ id: `local-helper-${currentView.messages.length}`, role: "assistant" as const, content: text }] : []),
                  ],
                }));
              });
            }}
          >
            <Field label="Message" htmlFor="helper-message">
              <Textarea id="helper-message" value={draft} onChange={(event) => setDraft(event.target.value)} />
            </Field>
            <Button type="submit" className="w-full sm:w-auto" disabled={pending || draft.trim().length === 0}>
              Send
            </Button>
          </form>
        </div>
      </Card>
    </div>
  );
}
