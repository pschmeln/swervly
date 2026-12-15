"use client";

import { useState, type FormEvent } from "react";
import { Button, Card, ErrorNote, Field, Textarea } from "@/components/ui";
import { toCsv } from "@/features/advisors/assistant/answer";
import { ASSISTANT_INTRO } from "@/features/advisors/assistant/copy";
import type { AdvisorAnswerView, AdvisorChatMessageView, AdvisorChatSnapshot } from "@/features/advisors/assistant/types";
import { ROUTES } from "@/lib/constants";

function downloadCsv(view: AdvisorAnswerView): void {
  const csv = toCsv(view.columns, view.rows);
  const blob = new Blob([csv], { type: "text/csv;charset=utf-8" });
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = "advisor-answer.csv";
  document.body.appendChild(link);
  link.click();
  link.remove();
  URL.revokeObjectURL(url);
}

function AnswerChart({ view }: { view: AdvisorAnswerView }) {
  const numbers = view.rows.map((row) => Number(row[1])).filter((value) => Number.isFinite(value));
  const max = Math.max(...numbers, 1);
  return (
    <ul className="grid w-full gap-3">
      {view.rows.map((row, index) => {
        const value = Number(row[1]);
        const numeric = row[1] !== "" && Number.isFinite(value);
        return (
          <li key={`${row[0]}-${index}`}>
            <div className="flex flex-wrap items-baseline justify-between gap-x-3 gap-y-1">
              <span className="min-w-0 break-words text-neutral-800">{row[0]}</span>
              <span className="font-semibold text-ink">{row[1]}</span>
            </div>
            {numeric ? (
              <div className="mt-1 h-3 rounded-full bg-neutral-100">
                <div className="h-3 rounded-full bg-ink" style={{ width: `${Math.max(4, (value / max) * 100)}%` }} />
              </div>
            ) : null}
          </li>
        );
      })}
    </ul>
  );
}

function AnswerTable({ view }: { view: AdvisorAnswerView }) {
  return (
    <div className="w-full max-w-full overflow-x-auto">
      <table className="w-full border-collapse text-left text-sm">
        <thead>
          <tr>
            {view.columns.map((column) => (
              <th key={column} className="border-b border-neutral-200 px-2 py-2 font-semibold text-ink">
                {column}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {view.rows.length === 0 ? (
            <tr>
              <td className="px-2 py-2 text-neutral-600" colSpan={view.columns.length}>
                Nothing to list.
              </td>
            </tr>
          ) : (
            view.rows.map((row, index) => (
              <tr key={index}>
                {view.columns.map((column, cellIndex) => (
                  <td key={column} className="border-b border-neutral-100 px-2 py-2 align-top break-words text-neutral-800">
                    {row[cellIndex] ?? ""}
                  </td>
                ))}
              </tr>
            ))
          )}
        </tbody>
      </table>
    </div>
  );
}

function AnswerBody({ message }: { message: AdvisorChatMessageView }) {
  if (message.role === "user") {
    return <p className="whitespace-pre-wrap break-words text-neutral-800">{message.text}</p>;
  }
  const view = message.view;
  return (
    <div className="grid w-full gap-3">
      <p className="whitespace-pre-wrap break-words text-neutral-800">{message.text}</p>
      {view ? (view.kind === "chart" ? <AnswerChart view={view} /> : <AnswerTable view={view} />) : null}
      {message.counted ? <p className="text-sm text-neutral-700">{message.counted}</p> : null}
      {view ? (
        <Button type="button" variant="secondary" className="w-full sm:w-auto" onClick={() => downloadCsv(view)}>
          Download CSV
        </Button>
      ) : null}
    </div>
  );
}

/** Advisor chat. The thread id is the one the server saved for this advisor. */
export function AdvisorAssistantChat({ initial }: { initial: AdvisorChatSnapshot }) {
  const [threadId, setThreadId] = useState(initial.threadId);
  const [messages, setMessages] = useState(initial.messages);
  const [draft, setDraft] = useState("");
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function send(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const message = draft.trim();
    if (!message || pending) return;
    setPending(true);
    setError(null);
    try {
      const response = await fetch(ROUTES.advisorAssistantApi, {
        method: "POST",
        headers: { "content-type": "application/json" },
        cache: "no-store",
        body: JSON.stringify(threadId ? { threadId, message } : { message }),
      });
      const payload = (await response.json()) as { ok?: boolean; data?: AdvisorChatSnapshot; error?: { message?: string } };
      if (!response.ok || !payload.ok || !payload.data) {
        setError(payload.error?.message ?? "The assistant couldn't answer. Try again.");
        return;
      }
      setThreadId(payload.data.threadId);
      setMessages(payload.data.messages);
      setDraft("");
    } catch {
      setError("The assistant couldn't answer. Try again.");
    } finally {
      setPending(false);
    }
  }

  return (
    <div className="grid w-full max-w-full gap-4">
      <Card>
        <p className="break-words text-neutral-800">{ASSISTANT_INTRO}</p>
      </Card>
      {messages.length === 0 ? (
        <Card>
          <p className="text-neutral-700">Ask a question about your school.</p>
        </Card>
      ) : (
        messages.map((message) => (
          <Card key={message.id}>
            <h2 className="text-sm font-semibold text-ink">{message.role === "user" ? "You" : "Assistant"}</h2>
            <div className="mt-2">
              <AnswerBody message={message} />
            </div>
          </Card>
        ))
      )}
      <Card>
        <form onSubmit={send} className="grid w-full gap-3">
          <Field label="Question" htmlFor="advisor-question">
            <Textarea
              id="advisor-question"
              name="message"
              value={draft}
              maxLength={3920}
              required
              disabled={pending}
              autoComplete="off"
              onChange={(event) => setDraft(event.target.value)}
            />
          </Field>
          <div className="flex flex-col gap-2 sm:flex-row">
            <Button type="submit" className="w-full sm:w-auto" disabled={pending || draft.trim() === ""}>
              {pending ? "Working…" : "Send"}
            </Button>
            <Button
              type="button"
              variant="secondary"
              className="w-full sm:w-auto"
              disabled={pending}
              onClick={() => {
                setThreadId(null);
                setMessages([]);
                setError(null);
              }}
            >
              New question
            </Button>
          </div>
          {error ? <ErrorNote>{error}</ErrorNote> : null}
        </form>
      </Card>
    </div>
  );
}
