"use client";

import { useState } from "react";
import { Button, Card, ErrorNote, Field, LikertScale, Select, TextInput } from "@/components/ui";
import {
  BUDGET_PRESETS,
  BUDGET_USD,
  groupSkillsByFamily,
  HOURS_PER_WEEK,
  isBudgetPreset,
  SKILL_RATING_ANCHORS,
  skillsComplete,
  timeframeTotal,
  TOTAL_WEEKS,
  type PlanSetupView,
  type SetupStep,
  type SkillRatingValue,
} from "@/features/action/setup-rules";
import { ROUTES } from "@/lib/constants";

type Screen = SetupStep | "saved";

const HOUR_OPTIONS = Array.from({ length: HOURS_PER_WEEK.max }, (_, index) => {
  const value = String(index + 1);
  return { value, label: value };
});

const WEEK_OPTIONS = Array.from({ length: TOTAL_WEEKS.max - TOTAL_WEEKS.min + 1 }, (_, index) => {
  const value = String(index + TOTAL_WEEKS.min);
  return { value, label: value };
});

function progressWidth(screen: Screen): string {
  if (screen === 1) return "w-1/3";
  if (screen === 2) return "w-2/3";
  return "w-full";
}

async function postSetup(url: string, body: unknown): Promise<PlanSetupView> {
  const response = await fetch(url, {
    method: "POST",
    headers: { accept: "application/json", "content-type": "application/json" },
    body: JSON.stringify(body),
  });
  let payload: unknown = null;
  try {
    payload = await response.json();
  } catch {
    payload = null;
  }
  if (
    response.ok &&
    payload &&
    typeof payload === "object" &&
    "ok" in payload &&
    payload.ok === true &&
    "data" in payload &&
    payload.data &&
    typeof payload.data === "object"
  ) {
    return payload.data as PlanSetupView;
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

function whole(value: string, min: number, max: number): number | null {
  if (!/^\d+$/.test(value)) return null;
  const number = Number(value);
  if (number < min || number > max) return null;
  return number;
}

export function PlanSetup({ initial, startStep }: { initial: PlanSetupView; startStep?: SetupStep }) {
  const [view, setView] = useState(initial);
  // Start-next opens step 2 with the saved timeframe. Step 1 still wins when direction is unconfirmed.
  const [screen, setScreen] = useState<Screen>(
    startStep === 2 && initial.resumeStep !== 1 ? 2 : initial.finished ? "saved" : initial.resumeStep,
  );
  const [skills, setSkills] = useState(initial.skills);
  const [hours, setHours] = useState(String(initial.draft?.hoursPerWeek ?? 6));
  const [weeks, setWeeks] = useState(String(initial.draft?.totalWeeks ?? 8));
  const [budget, setBudget] = useState(String(initial.draft?.budgetUsd ?? 50));
  const [customBudget, setCustomBudget] = useState(
    initial.draft?.budgetUsd != null && !isBudgetPreset(initial.draft.budgetUsd),
  );
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const hoursNumber = whole(hours, HOURS_PER_WEEK.min, HOURS_PER_WEEK.max);
  const weeksNumber = whole(weeks, TOTAL_WEEKS.min, TOTAL_WEEKS.max);
  const budgetNumber = whole(budget, BUDGET_USD.min, BUDGET_USD.max);
  const total =
    hoursNumber != null && weeksNumber != null && budgetNumber != null
      ? timeframeTotal(hoursNumber, weeksNumber, budgetNumber)
      : null;
  const stepNumber: SetupStep = screen === "saved" ? 3 : screen;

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

  function take(next: PlanSetupView) {
    setView(next);
    setSkills(next.skills);
  }

  if (!view.available) {
    return (
      <Card>
        <p className="text-ink-2">My plan setup is not available on this database yet.</p>
      </Card>
    );
  }

  return (
    <Card>
      <div className="grid min-w-0 gap-4">
        <div>
          <p className="text-sm font-semibold text-ink">Step {stepNumber} of 3</p>
          <div
            role="progressbar"
            aria-label="Setup progress"
            aria-valuemin={1}
            aria-valuemax={3}
            aria-valuenow={stepNumber}
            className="mt-2 h-2 overflow-hidden rounded-full bg-neutral-200"
          >
            <div className={`h-full bg-ink ${progressWidth(screen)}`} />
          </div>
        </div>

        {screen === 1 ? (
          <section className="grid min-w-0 gap-3">
            <h2 className="text-lg font-semibold text-ink">Confirm direction</h2>
            {view.direction ? (
              <>
                <p className="text-sm text-ink-2">This is the career saved on Direction.</p>
                <p className="flex flex-wrap items-baseline gap-x-3 gap-y-1">
                  <span className="font-serif text-2xl text-ink">{view.direction.title}</span>
                  <Button href={ROUTES.direction} variant="secondary" className="w-full sm:w-auto">
                    Change
                  </Button>
                </p>
                <Button
                  type="button"
                  className="w-full sm:w-auto"
                  disabled={pending}
                  onClick={() =>
                    void run(async () => {
                      take(await postSetup(ROUTES.actionSetupDirection, {}));
                      setScreen(2);
                    })
                  }
                >
                  Save and continue
                </Button>
              </>
            ) : (
              <>
                <p className="text-ink">Pick a direction first.</p>
                <Button href={ROUTES.direction} className="w-full sm:w-auto">
                  Open Direction
                </Button>
              </>
            )}
          </section>
        ) : null}

        {screen === 2 ? (
          <section className="grid min-w-0 gap-4">
            <h2 className="text-lg font-semibold text-ink">Timeframe</h2>
            <div className="grid min-w-0 gap-4 sm:grid-cols-2">
              <Field label="Hours per week" htmlFor="setup-hours">
                <Select id="setup-hours" value={hours} onChange={setHours} options={HOUR_OPTIONS} />
              </Field>
              <Field label="Weeks" htmlFor="setup-weeks">
                <Select id="setup-weeks" value={weeks} onChange={setWeeks} options={WEEK_OPTIONS} />
              </Field>
            </div>
            <fieldset className="min-w-0 border-0 p-0">
              <legend className="text-sm font-semibold text-ink">Budget</legend>
              <div className="mt-2 flex flex-col gap-x-6 gap-y-1 sm:flex-row sm:flex-wrap">
                {BUDGET_PRESETS.map((amount) => (
                  <label key={amount} className="flex min-h-12 items-center gap-3 text-base text-ink">
                    <input
                      type="radio"
                      name="setup-budget"
                      className="size-5 shrink-0 accent-[var(--accent)]"
                      checked={!customBudget && budgetNumber === amount}
                      onChange={() => {
                        setCustomBudget(false);
                        setBudget(String(amount));
                      }}
                    />
                    ${amount}
                  </label>
                ))}
                <label className="flex min-h-12 items-center gap-3 text-base text-ink">
                  <input
                    type="radio"
                    name="setup-budget"
                    className="size-5 shrink-0 accent-[var(--accent)]"
                    checked={customBudget}
                    onChange={() => setCustomBudget(true)}
                  />
                  Custom, up to ${BUDGET_USD.max}
                </label>
              </div>
              {customBudget ? (
                <div className="mt-2 flex max-w-xs items-center gap-2">
                  <span aria-hidden="true" className="text-lg font-semibold text-ink">
                    $
                  </span>
                  <TextInput
                    id="setup-custom-budget"
                    aria-label={`Custom budget in dollars, up to ${BUDGET_USD.max}`}
                    inputMode="numeric"
                    value={budget}
                    onChange={(event) => setBudget(event.target.value)}
                  />
                </div>
              ) : null}
            </fieldset>
            <p aria-live="polite" className="text-base text-ink">
              {total ?? "Choose hours, weeks, and a budget."}
            </p>
            <div className="flex flex-col gap-2 sm:flex-row">
              <Button type="button" variant="secondary" className="w-full sm:w-auto" disabled={pending} onClick={() => setScreen(1)}>
                Back
              </Button>
              <Button
                type="button"
                className="w-full sm:w-auto"
                disabled={pending || total == null}
                onClick={() =>
                  void run(async () => {
                    if (hoursNumber == null || weeksNumber == null || budgetNumber == null) return;
                    take(
                      await postSetup(ROUTES.actionSetupTimeframe, {
                        hoursPerWeek: hoursNumber,
                        totalWeeks: weeksNumber,
                        budgetUsd: budgetNumber,
                      }),
                    );
                    setScreen(3);
                  })
                }
              >
                Save and continue
              </Button>
            </div>
          </section>
        ) : null}

        {screen === 3 ? (
          <section className="grid min-w-0 gap-5">
            <h2 className="text-lg font-semibold text-ink">Skill ratings</h2>
            <p className="text-sm text-ink-2">Rate every skill for this direction. You can change a rating later.</p>
            <ol aria-label="What the numbers mean" className="flex flex-wrap gap-x-5 gap-y-1 text-sm text-ink-2">
              {SKILL_RATING_ANCHORS.map((label, index) => (
                <li key={label}>
                  <span className="font-semibold text-ink">{index + 1}</span> {label}
                </li>
              ))}
            </ol>
            {skills.length === 0 ? <p className="text-ink">This direction has no skill list yet.</p> : null}
            {groupSkillsByFamily(skills).map((group) => (
              <div key={group.family} className="grid min-w-0 gap-3">
                <h3 className="text-base font-semibold text-ink">{group.family}</h3>
                <div className="grid min-w-0 gap-3 md:grid-cols-2 xl:grid-cols-3">
                  {group.skills.map((skill) => (
                    <fieldset key={skill.skillId} className="min-w-0 rounded-xl border border-neutral-200 p-3">
                      <legend className="sr-only">{skill.name}</legend>
                      <p aria-hidden="true" className="text-base font-medium text-ink">
                        {skill.name}
                      </p>
                      <p className="mb-2 text-sm leading-snug text-ink-2">{skill.description}</p>
                      <LikertScale
                        name={skill.skillId}
                        value={skill.rating}
                        labels={SKILL_RATING_ANCHORS}
                        compact
                        onChange={(value) => {
                          const rating = value as SkillRatingValue;
                          setSkills((current) =>
                            current.map((item) => (item.skillId === skill.skillId ? { ...item, rating } : item)),
                          );
                          void postSetup(ROUTES.actionSetupRatings, { ratings: [{ skillId: skill.skillId, rating }] })
                            .then((next) => setView(next))
                            .catch((caught: unknown) => {
                              setError(caught instanceof Error ? caught.message : "Something went wrong. Try again.");
                            });
                        }}
                      />
                    </fieldset>
                  ))}
                </div>
              </div>
            ))}
            <div className="flex flex-col gap-2 sm:flex-row">
              <Button type="button" variant="secondary" className="w-full sm:w-auto" disabled={pending} onClick={() => setScreen(2)}>
                Back
              </Button>
              <Button
                type="button"
                className="w-full sm:w-auto"
                disabled={pending || !skillsComplete(skills)}
                onClick={() =>
                  void run(async () => {
                    if (!skillsComplete(skills)) return;
                    const ratings = skills.flatMap((skill) =>
                      skill.rating == null ? [] : [{ skillId: skill.skillId, rating: skill.rating }],
                    );
                    take(await postSetup(ROUTES.actionSetupRatings, { ratings, finish: true }));
                    setScreen("saved");
                  })
                }
              >
                Save and continue
              </Button>
            </div>
          </section>
        ) : null}

        {screen === "saved" ? (
          <section className="grid min-w-0 gap-3">
            <h2 className="text-lg font-semibold text-ink">Setup saved</h2>
            <p className="text-ink">{view.direction?.title ?? "Your direction"}</p>
            {view.draft?.hoursPerWeek != null && view.draft.totalWeeks != null && view.draft.budgetUsd != null ? (
              <p className="text-ink">{timeframeTotal(view.draft.hoursPerWeek, view.draft.totalWeeks, view.draft.budgetUsd)}</p>
            ) : null}
            <p className="text-sm text-ink-2">Your skill ratings are saved. You can change them any time.</p>
            <div className="flex flex-col gap-2 sm:flex-row">
              <Button type="button" variant="secondary" className="w-full sm:w-auto" onClick={() => setScreen(1)}>
                Edit direction
              </Button>
              <Button type="button" variant="secondary" className="w-full sm:w-auto" onClick={() => setScreen(2)}>
                Edit timeframe
              </Button>
              <Button type="button" variant="secondary" className="w-full sm:w-auto" onClick={() => setScreen(3)}>
                Edit ratings
              </Button>
            </div>
          </section>
        ) : null}

        {error ? <ErrorNote>{error}</ErrorNote> : null}
      </div>
    </Card>
  );
}
