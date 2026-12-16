"use client";

import { useRef, useState } from "react";
import { Button, Card, ErrorNote, TextInput } from "@/components/ui";
import type { GeneratedProject } from "@/features/action/project-output";
import { ROUTES } from "@/lib/constants";

type SavedTask = { id: string; title: string; status: string; weekNumber: number };

async function postJson(url: string, body: unknown): Promise<unknown> {
  const response = await fetch(url, {
    method: "POST",
    headers: { accept: "application/json", "content-type": "application/json" },
    body: JSON.stringify(body),
  });
  return readJson(response);
}

async function sendTask(id: string, method: "PATCH" | "DELETE", body?: unknown): Promise<unknown> {
  const response = await fetch(ROUTES.actionTask.replace("[id]", id), {
    method,
    headers: { accept: "application/json", "content-type": "application/json" },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  return readJson(response);
}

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

function isProject(value: unknown): value is GeneratedProject {
  return Boolean(value && typeof value === "object" && "title" in value && "weeks" in value);
}

export function ProjectGenerate({ planId, directionTitle }: { planId: string; directionTitle: string }) {
  const [project, setProject] = useState<GeneratedProject | null>(null);
  const [tasks, setTasks] = useState<SavedTask[] | null>(null);
  const [drafts, setDrafts] = useState<Record<string, string>>({});
  const [pending, setPending] = useState(false);
  const [working, setWorking] = useState<"generate" | "accept" | null>(null);
  const [error, setError] = useState<string | null>(null);
  // `pending` only updates on the next render, so a fast double click could start two requests.
  // The ref blocks the second one right away.
  const busy = useRef(false);

  async function run(task: () => Promise<void>, kind?: "generate" | "accept") {
    if (busy.current) return;
    busy.current = true;
    setPending(true);
    setWorking(kind ?? null);
    setError(null);
    try {
      await task();
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : "Something went wrong. Try again.");
    } finally {
      busy.current = false;
      setPending(false);
      setWorking(null);
    }
  }

  return (
    <Card>
      <div className="grid min-w-0 gap-4">
        <div className="min-w-0">
          <h2 className="text-lg font-semibold text-ink">Your project</h2>
          <p className="break-words text-sm text-ink-2">{directionTitle}</p>
        </div>

        {project && !tasks ? (
          <div className="grid min-w-0 gap-4">
            <div className="min-w-0">
              <p className="break-words font-serif text-2xl text-ink">{project.title}</p>
              <p className="mt-2 break-words text-base text-ink">{project.summary}</p>
            </div>
            <p className="break-words text-sm text-ink-2">{project.why}</p>
            <p className="break-words text-base text-ink">
              <span className="font-semibold">You will end with: </span>
              {project.deliverable}
            </p>
            <ul className="grid gap-1 text-sm text-ink">
              {Object.entries(project.style_notes).map(([key, note]) => (
                <li key={key} className="break-words">
                  {note}
                </li>
              ))}
            </ul>
            {project.materials.length > 0 ? (
              <ul className="grid gap-1 text-sm text-ink">
                {project.materials.map((item) => (
                  <li key={`${item.item}-${item.cost}`} className="break-words">
                    {item.item}: ${item.cost}
                  </li>
                ))}
              </ul>
            ) : (
              <p className="text-sm text-ink-2">No materials to buy.</p>
            )}
            <p className="break-words text-sm text-ink-2">{project.safety_note}</p>
            <ol className="grid gap-3">
              {project.weeks.map((week, index) => (
                <li key={`week-${index}`} className="min-w-0">
                  <p className="break-words font-semibold text-ink">
                    Week {index + 1}: {week.goal}
                  </p>
                  <ul className="mt-1 grid gap-1">
                    {week.tasks.map((task) => (
                      <li key={`${week.goal}-${task.title}`} className="break-words text-sm text-ink">
                        {task.title} ({task.hours} h)
                      </li>
                    ))}
                  </ul>
                </li>
              ))}
            </ol>
          </div>
        ) : null}

        {tasks ? (
          <div className="grid min-w-0 gap-3">
            <p className="text-ink">Project saved. You can rename or delete a task.</p>
            <ul className="grid gap-3">
              {tasks.map((task) => (
                <li key={task.id} className="grid min-w-0 gap-2">
                  <p className="text-sm text-ink-2">Week {task.weekNumber}</p>
                  <TextInput
                    id={`task-title-${task.id}`}
                    aria-label={`Title for week ${task.weekNumber}`}
                    value={drafts[task.id] ?? task.title}
                    onChange={(event) => setDrafts((current) => ({ ...current, [task.id]: event.target.value }))}
                  />
                  <div className="flex flex-col gap-2 sm:flex-row">
                    <Button
                      type="button"
                      className="w-full sm:w-auto"
                      disabled={pending}
                      onClick={() =>
                        void run(async () => {
                          const title = (drafts[task.id] ?? task.title).trim();
                          if (!title) return;
                          await sendTask(task.id, "PATCH", { title });
                          setTasks((current) => current?.map((item) => (item.id === task.id ? { ...item, title } : item)) ?? null);
                        })
                      }
                    >
                      Rename
                    </Button>
                    <Button
                      type="button"
                      variant="secondary"
                      className="w-full sm:w-auto"
                      disabled={pending}
                      onClick={() =>
                        void run(async () => {
                          await sendTask(task.id, "DELETE");
                          setTasks((current) => current?.filter((item) => item.id !== task.id) ?? null);
                        })
                      }
                    >
                      Delete
                    </Button>
                  </div>
                </li>
              ))}
            </ul>
          </div>
        ) : null}

        {tasks ? null : (
          <div className="flex flex-col gap-2 sm:flex-row">
            {project ? (
              <Button
                type="button"
                className="w-full sm:w-auto"
                disabled={pending}
                onClick={() =>
                  void run(async () => {
                    const data = await postJson(ROUTES.actionProjectAccept, { planId, project });
                    if (!data || typeof data !== "object" || !("tasks" in data) || !Array.isArray(data.tasks)) {
                      throw new Error("Something went wrong. Try again.");
                    }
                    setTasks(data.tasks as SavedTask[]);
                  }, "accept")
                }
              >
                {working === "accept" ? "Saving…" : "Accept project"}
              </Button>
            ) : null}
            <Button
              type="button"
              variant={project ? "secondary" : "primary"}
              className="w-full sm:w-auto"
              disabled={pending}
              onClick={() =>
                void run(async () => {
                  const data = await postJson(ROUTES.actionProjectGenerate, { planId });
                  if (!isProject(data)) throw new Error("Something went wrong. Try again.");
                  setProject(data);
                }, "generate")
              }
            >
              {working === "generate" ? (
                <>
                  <span
                    aria-hidden="true"
                    className="h-4 w-4 animate-spin rounded-full border-2 border-current border-t-transparent"
                  />
                  Generating…
                </>
              ) : project ? (
                "Regenerate"
              ) : (
                "Generate a project"
              )}
            </Button>
          </div>
        )}

        <p role="status" aria-live="polite" className="text-sm text-ink-2">
          {working === "generate" ? "Writing your project. This can take up to a minute; keep this page open." : ""}
        </p>

        {error ? <ErrorNote>{error}</ErrorNote> : null}
      </div>
    </Card>
  );
}
