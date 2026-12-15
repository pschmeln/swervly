"use client";

import { useState } from "react";
import { Button, Card, Checkbox, ErrorNote, Field, LikertScale, Textarea, TextInput } from "@/components/ui";
import { NEXT_PROJECT_HREF, type ProjectFinishState } from "@/features/action/complete";
import { SERVICE_FEEDBACK_NOTICE } from "@/features/advisors/notice";
import { ROUTES } from "@/lib/constants";

const RATING_LABELS = ["Poor", "Fair", "Good", "Very good", "Excellent"] as const;

async function postJson(url: string, body: unknown): Promise<unknown> {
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

function isState(value: unknown): value is ProjectFinishState {
  return Boolean(value && typeof value === "object" && "past" in value);
}

function stateFrom(value: unknown): ProjectFinishState | null {
  if (isState(value)) return value;
  if (value && typeof value === "object" && "state" in value && isState(value.state)) return value.state;
  return null;
}

function capFrom(value: unknown): string | null {
  if (!value || typeof value !== "object" || !("capMessage" in value)) return null;
  return typeof value.capMessage === "string" ? value.capMessage : null;
}

export function ProjectFinish({ initial }: { initial: ProjectFinishState }) {
  const [view, setView] = useState(initial);
  const [built, setBuilt] = useState(initial.active?.built ?? "");
  const [measured, setMeasured] = useState(initial.active?.measured ?? "");
  const [hardest, setHardest] = useState(initial.active?.hardest ?? "");
  const [link, setLink] = useState(initial.active?.link ?? "");
  const [bullets, setBullets] = useState(initial.active?.bullets ?? []);
  const [rating, setRating] = useState<number | null>(null);
  const [worked, setWorked] = useState("");
  const [change, setChange] = useState("");
  const [contact, setContact] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const active = view.active;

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

  function take(data: unknown) {
    const next = stateFrom(data);
    if (!next) return;
    setView(next);
    setBullets(next.active?.bullets ?? []);
    setNotice(capFrom(data));
  }

  if (!active && view.past.length === 0) return null;

  return (
    <div className="grid min-w-0 gap-4">
      {active && !active.completed ? (
        <Card>
          <form
            className="grid min-w-0 gap-4"
            onSubmit={(event) => {
              event.preventDefault();
              void run(async () => {
                take(
                  await postJson(ROUTES.actionProjectComplete, {
                    planId: active.planId,
                    built,
                    measured,
                    hardest,
                    link,
                  }),
                );
              });
            }}
          >
            <h2 className="text-lg font-semibold text-ink">Finish project</h2>
            <Field label="What you built" htmlFor="finish-built">
              <Textarea id="finish-built" value={built} onChange={(event) => setBuilt(event.target.value)} required maxLength={2000} />
            </Field>
            <Field label="A result or a number you measured" htmlFor="finish-measured" hint="Optional. Leave this blank if you did not measure one.">
              <Textarea id="finish-measured" value={measured} onChange={(event) => setMeasured(event.target.value)} maxLength={500} />
            </Field>
            <Field label="The hardest part and how you solved it" htmlFor="finish-hardest">
              <Textarea id="finish-hardest" value={hardest} onChange={(event) => setHardest(event.target.value)} required maxLength={2000} />
            </Field>
            <Field label="A link" htmlFor="finish-link" hint="Optional. Use http:// or https://.">
              <TextInput id="finish-link" value={link} onChange={(event) => setLink(event.target.value)} inputMode="url" maxLength={500} />
            </Field>
            <Button type="submit" className="w-full sm:w-auto" disabled={pending}>
              Finish project
            </Button>
          </form>
        </Card>
      ) : null}

      {active?.completed ? (
        <Card>
          <div className="grid min-w-0 gap-3">
            <h2 className="text-lg font-semibold text-ink">Resume bullets</h2>
            <p className="text-sm text-ink-2">Three bullets from your answers. You can edit them.</p>
            {bullets.length === 0 ? (
              <Button
                type="button"
                className="w-full sm:w-auto"
                disabled={pending}
                onClick={() =>
                  void run(async () => {
                    take(await postJson(ROUTES.actionProjectBullets, { planId: active.planId }));
                  })
                }
              >
                Write resume bullets
              </Button>
            ) : (
              <>
                {bullets.map((bullet, index) => (
                  <Field key={index} label={`Bullet ${index + 1}`} htmlFor={`bullet-${index}`}>
                    <Textarea
                      id={`bullet-${index}`}
                      value={bullet}
                      maxLength={500}
                      onChange={(event) => {
                        const next = [...bullets];
                        next[index] = event.target.value;
                        setBullets(next);
                      }}
                    />
                  </Field>
                ))}
                <div className="flex flex-col gap-2 sm:flex-row sm:flex-wrap">
                  <Button
                    type="button"
                    className="w-full sm:w-auto"
                    disabled={pending || bullets.some((bullet) => bullet.trim().length === 0)}
                    onClick={() =>
                      void run(async () => {
                        take(
                          await postJson(ROUTES.actionProjectBulletsSave, {
                            planId: active.planId,
                            bullets: bullets.map((bullet) => bullet.trim()),
                          }),
                        );
                      })
                    }
                  >
                    Save bullets
                  </Button>
                  <Button
                    type="button"
                    variant="secondary"
                    className="w-full sm:w-auto"
                    disabled={pending}
                    onClick={() =>
                      void run(async () => {
                        const text = bullets.map((bullet) => `• ${bullet.trim()}`).join("\n");
                        await navigator.clipboard.writeText(text);
                        setCopied(true);
                      })
                    }
                  >
                    {copied ? "Copied" : "Copy all"}
                  </Button>
                  <Button
                    type="button"
                    variant="secondary"
                    className="w-full sm:w-auto"
                    disabled={pending}
                    onClick={() =>
                      void run(async () => {
                        take(await postJson(ROUTES.actionProjectBullets, { planId: active.planId }));
                      })
                    }
                  >
                    Write again
                  </Button>
                </div>
              </>
            )}
            {notice ? (
              <p role="status" className="text-sm text-ink">
                {notice}
              </p>
            ) : null}
          </div>
        </Card>
      ) : null}

      {active?.completed && active.bullets.length > 0 && active.feedback === "open" ? (
        <Card>
          <form
            className="grid min-w-0 gap-4"
            onSubmit={(event) => {
              event.preventDefault();
              void run(async () => {
                if (rating == null) {
                  setError("Choose a rating from 1 to 5.");
                  return;
                }
                take(
                  await postJson(ROUTES.actionProjectFeedback, {
                    planId: active.planId,
                    rating,
                    worked,
                    change,
                    okToContact: contact,
                  }),
                );
              });
            }}
          >
            <h2 className="text-lg font-semibold text-ink">Help us improve Swervly</h2>
            <p className="text-sm text-ink-2">{SERVICE_FEEDBACK_NOTICE}</p>
            <fieldset className="min-w-0 border-0 p-0">
              <legend className="mb-2 text-sm font-semibold text-ink">Rating</legend>
              <LikertScale name="service-rating" value={rating} onChange={setRating} labels={RATING_LABELS} />
            </fieldset>
            <Field label="What worked?" htmlFor="feedback-worked">
              <Textarea id="feedback-worked" value={worked} onChange={(event) => setWorked(event.target.value)} maxLength={2000} />
            </Field>
            <Field label="What should we change?" htmlFor="feedback-change">
              <Textarea id="feedback-change" value={change} onChange={(event) => setChange(event.target.value)} maxLength={2000} />
            </Field>
            <Checkbox id="feedback-contact" label="OK to contact me" checked={contact} onChange={(event) => setContact(event.target.checked)} />
            <div className="flex flex-col gap-2 sm:flex-row">
              <Button type="submit" className="w-full sm:w-auto" disabled={pending}>
                Send feedback
              </Button>
              <Button
                type="button"
                variant="secondary"
                className="w-full sm:w-auto"
                disabled={pending}
                onClick={() =>
                  void run(async () => {
                    take(await postJson(ROUTES.actionProjectFeedbackSkip, { planId: active.planId }));
                  })
                }
              >
                Skip
              </Button>
            </div>
          </form>
        </Card>
      ) : null}

      {active?.completed ? (
        <Button
          type="button"
          className="w-full sm:w-auto"
          disabled={pending}
          onClick={() =>
            void run(async () => {
              const data = await postJson(ROUTES.actionProjectNext, { planId: active.planId });
              const href =
                data && typeof data === "object" && "nextHref" in data && typeof data.nextHref === "string"
                  ? data.nextHref
                  : NEXT_PROJECT_HREF;
              window.location.assign(href);
            })
          }
        >
          Start your next project
        </Button>
      ) : null}

      {view.past.length > 0 ? (
        <section className="grid min-w-0 gap-3">
          <h2 className="text-lg font-semibold text-ink">Past projects</h2>
          {view.past.map((project) => (
            <Card key={project.planId}>
              <h3 className="break-words text-base font-semibold text-ink">{project.title}</h3>
              {project.completedAt ? <p className="text-sm text-ink-2">{project.completedAt.slice(0, 10)}</p> : null}
              {project.bullets.length > 0 ? (
                <ul className="mt-2 grid gap-2">
                  {project.bullets.map((bullet, index) => (
                    <li key={`${project.planId}-${index}`} className="break-words text-ink">
                      {bullet}
                    </li>
                  ))}
                </ul>
              ) : (
                <p className="mt-2 text-sm text-ink-2">No resume bullets saved.</p>
              )}
            </Card>
          ))}
        </section>
      ) : null}

      {error ? <ErrorNote>{error}</ErrorNote> : null}
    </div>
  );
}
