"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import { Button, Card, ErrorNote } from "@/components/ui";
import { readApiJson } from "@/features/review/components/api-client";
import { ROUTES } from "@/lib/constants";
import { ADVISOR_FEEDBACK_INTRO, CATEGORY_LABELS, waitingLine } from "../copy";
import type { AdvisorFeedbackItem, AdvisorFeedbackView } from "../release";

function HideButton({ id }: { id: string }) {
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | undefined>();

  async function onHide() {
    if (busy || !window.confirm("Hide this feedback? Use this for abuse or spam. The student will see that an advisor hid it.")) return;
    setBusy(true);
    setError(undefined);
    try {
      const result = await readApiJson<{ id: string }>(await fetch(ROUTES.advisorFeedbackHide.replace("[id]", id), { method: "POST" }));
      if (!result.ok) {
        setError(result.error.message);
        return;
      }
      router.refresh();
    } catch {
      setError("Could not hide this. Try again.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="flex flex-col gap-1">
      <Button variant="secondary" className="w-full sm:w-auto" disabled={busy} onClick={() => void onHide()}>
        {busy ? "Hiding…" : "Hide"}
      </Button>
      {error ? <ErrorNote>{error}</ErrorNote> : null}
    </div>
  );
}

function Item({ item }: { item: AdvisorFeedbackItem }) {
  return (
    <li className="flex flex-col gap-2 border-t border-neutral-200 pt-3 first:border-t-0 first:pt-0">
      <p className="text-sm text-neutral-600">
        {CATEGORY_LABELS[item.category]} · {item.when === "last_12_months" ? "Last 12 months" : "Older"}
        {item.email ? <> · <span className="break-all">{item.email}</span></> : " · Anonymous"}
      </p>
      <p className="whitespace-pre-wrap break-words text-neutral-800">{item.body}</p>
      <HideButton id={item.id} />
    </li>
  );
}

export function AdvisorFeedbackPage({ view }: { view: AdvisorFeedbackView }) {
  return (
    <div className="flex flex-col gap-4">
      <Card>
        <p className="text-neutral-800">{ADVISOR_FEEDBACK_INTRO}</p>
        {view.waitingEmployers > 0 ? <p className="mt-3 text-neutral-700">{waitingLine(view.waitingEmployers)}</p> : null}
      </Card>
      {view.groups.length === 0 ? (
        <Card>
          <p className="text-neutral-700">No feedback to show yet.</p>
        </Card>
      ) : (
        view.groups.map((group) => (
          <Card key={group.employerName}>
            <h2 className="break-words text-lg font-semibold text-neutral-900">{group.employerName}</h2>
            <ul className="mt-3 flex flex-col gap-3">
              {group.items.map((item) => (
                <Item key={item.id} item={item} />
              ))}
            </ul>
          </Card>
        ))
      )}
    </div>
  );
}
