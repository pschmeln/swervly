"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import { Button, Card, Checkbox, ErrorNote, Field, Select, Textarea } from "@/components/ui";
import { readApiJson } from "@/features/review/components/api-client";
import { ROUTES } from "@/lib/constants";
import { ALREADY_RELEASED, CATEGORY_LABELS, HIDDEN_BY_ADVISOR, NAME_ALREADY_SHOWN, NAME_STAYS, SHOW_NAME_LABEL } from "../copy";
import { MAX_BODY, type CoopFeedbackCategory } from "../schemas";
import { CATEGORY_OPTIONS } from "./coop-feedback-form";

/** What the student's own list shows. Dates are the student's own, so the month is fine here. */
export type OwnFeedbackListItem = {
  id: string;
  employerName: string;
  category: CoopFeedbackCategory;
  body: string;
  showName: boolean;
  hidden: boolean;
  /** Anonymous and sent before the latest weekly release: only "show my name" and delete are offered. */
  locked: boolean;
  sentLabel: string;
};

/** "Show my name" only goes one way: once shown, the box is replaced by how to undo it. */
export function ShowNameControl({ item, checked, onChange }: { item: OwnFeedbackListItem; checked: boolean; onChange: (value: boolean) => void }) {
  if (item.showName) {
    return (
      <p className="text-sm text-neutral-700">
        {NAME_STAYS} {NAME_ALREADY_SHOWN}
      </p>
    );
  }
  return <Checkbox id={`show-name-${item.id}`} label={SHOW_NAME_LABEL} checked={checked} onChange={(event) => onChange(event.target.checked)} />;
}

function FeedbackItem({ item }: { item: OwnFeedbackListItem }) {
  const router = useRouter();
  const [editing, setEditing] = useState(false);
  const [category, setCategory] = useState<string>(item.category);
  const [body, setBody] = useState(item.body);
  const [showName, setShowName] = useState(item.showName);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | undefined>();
  const url = ROUTES.coopFeedbackItem.replace("[id]", item.id);

  async function send(method: "PATCH" | "DELETE") {
    if (busy) return;
    if (method === "DELETE" && !window.confirm("Delete this feedback? This cannot be undone.")) return;
    setBusy(true);
    setError(undefined);
    try {
      const response = await fetch(url, {
        method,
        ...(method === "PATCH"
          ? { headers: { "content-type": "application/json" }, body: JSON.stringify({ category, body, showName }) }
          : {}),
      });
      const result = await readApiJson<{ id: string }>(response);
      if (!result.ok) {
        setError(result.error.message);
        return;
      }
      setEditing(false);
      router.refresh();
    } catch {
      setError("Could not save. Check your connection and try again.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <Card>
      <div className="flex flex-col gap-3">
        <div>
          <h3 className="break-words text-base font-semibold text-neutral-900">{item.employerName}</h3>
          <p className="mt-1 text-sm text-neutral-600">
            {CATEGORY_LABELS[item.category]} · {item.sentLabel} · {item.showName ? "With your school email" : "Anonymous"}
          </p>
          {item.hidden ? <p className="mt-1 text-sm font-medium text-amber-800">{HIDDEN_BY_ADVISOR}</p> : null}
          {item.locked ? <p className="mt-1 text-sm text-neutral-700">{ALREADY_RELEASED}</p> : null}
        </div>
        {editing && item.locked ? (
          <div className="flex flex-col gap-3">
            <p className="whitespace-pre-wrap break-words text-neutral-800">{item.body}</p>
            <ShowNameControl item={item} checked={showName} onChange={setShowName} />
          </div>
        ) : editing ? (
          <div className="flex flex-col gap-3">
            <Field label="Category" htmlFor={`category-${item.id}`}>
              <Select id={`category-${item.id}`} value={category} onChange={setCategory} options={CATEGORY_OPTIONS} />
            </Field>
            <Field label="Your feedback" htmlFor={`body-${item.id}`} hint={`${body.length} / ${MAX_BODY}`}>
              <Textarea id={`body-${item.id}`} value={body} maxLength={MAX_BODY} onChange={(event) => setBody(event.target.value)} />
            </Field>
            <ShowNameControl item={item} checked={showName} onChange={setShowName} />
          </div>
        ) : (
          <p className="whitespace-pre-wrap break-words text-neutral-800">{item.body}</p>
        )}
        <div className="flex flex-wrap gap-2">
          {editing ? (
            <>
              <Button disabled={busy} onClick={() => void send("PATCH")}>{busy ? "Saving…" : "Save changes"}</Button>
              <Button variant="secondary" disabled={busy} onClick={() => setEditing(false)}>Cancel</Button>
            </>
          ) : (
            <>
              <Button variant="secondary" disabled={busy} onClick={() => setEditing(true)}>Edit</Button>
              <Button variant="secondary" disabled={busy} onClick={() => void send("DELETE")}>{busy ? "Deleting…" : "Delete"}</Button>
            </>
          )}
        </div>
        {error ? <ErrorNote>{error}</ErrorNote> : null}
      </div>
    </Card>
  );
}

export function MyCoopFeedback({ items }: { items: OwnFeedbackListItem[] }) {
  if (items.length === 0) return <p className="text-neutral-700">You haven&apos;t sent any feedback yet.</p>;
  return (
    <div className="flex flex-col gap-3">
      {items.map((item) => (
        <FeedbackItem key={item.id} item={item} />
      ))}
    </div>
  );
}
