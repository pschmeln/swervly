"use client";

import { useRouter } from "next/navigation";
import { useState, type FormEvent } from "react";
import { Button, Checkbox, ErrorNote, Field, Select, Textarea, TextInput } from "@/components/ui";
import { readApiJson } from "@/features/review/components/api-client";
import { ROUTES } from "@/lib/constants";
import {
  CATEGORY_LABELS,
  FORM_WARNING_END,
  FORM_WARNING_FALLBACK_OFFICE,
  FORM_WARNING_START,
  RELEASE_NOTE,
  SHOW_NAME_LABEL,
  type CoopOffice,
} from "../copy";
import { COOP_FEEDBACK_CATEGORIES, MAX_BODY, MAX_EMPLOYER_NAME } from "../schemas";

export type CoopChoice = { rotationId: string; employerName: string };

const OTHER = "other";

export const CATEGORY_OPTIONS = COOP_FEEDBACK_CATEGORIES.map((value) => ({ value, label: CATEGORY_LABELS[value] }));

/** The warning above the form (D3, R2), with the school's co-op office when Swervly knows it. */
export function FeedbackWarning({ office }: { office: CoopOffice | null }) {
  return (
    <p className="text-neutral-800">
      {FORM_WARNING_START}{" "}
      {office ? (
        <a className="font-medium underline underline-offset-2" href={office.url} target="_blank" rel="noreferrer">
          {office.label}
        </a>
      ) : (
        FORM_WARNING_FALLBACK_OFFICE
      )}{" "}
      {FORM_WARNING_END}
    </p>
  );
}

export function CoopFeedbackForm({ coops, initialRotationId, office }: { coops: CoopChoice[]; initialRotationId?: string; office: CoopOffice | null }) {
  const router = useRouter();
  const firstChoice = coops.some((coop) => coop.rotationId === initialRotationId) ? initialRotationId! : (coops[0]?.rotationId ?? OTHER);
  const [employer, setEmployer] = useState(firstChoice);
  const [otherName, setOtherName] = useState("");
  const [category, setCategory] = useState("");
  const [body, setBody] = useState("");
  const [showName, setShowName] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | undefined>();
  const [fields, setFields] = useState<Record<string, string>>({});
  const [sent, setSent] = useState(false);

  const employerOptions = [
    ...coops.map((coop) => ({ value: coop.rotationId, label: coop.employerName })),
    { value: OTHER, label: "Other employer" },
  ];

  async function onSubmit(event: FormEvent) {
    event.preventDefault();
    if (saving) return;
    setSaving(true);
    setError(undefined);
    setFields({});
    setSent(false);
    try {
      const response = await fetch(ROUTES.coopFeedbackApi, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          employer: employer === OTHER ? { kind: "other", name: otherName } : { kind: "rotation", rotationId: employer },
          category,
          body,
          showName,
        }),
      });
      const result = await readApiJson<{ id: string }>(response);
      if (!result.ok) {
        setError(result.error.message);
        setFields(result.error.fields ?? {});
        return;
      }
      setBody("");
      setCategory("");
      setShowName(false);
      setSent(true);
      router.refresh();
    } catch {
      setError("Could not send your feedback. Check your connection and try again.");
    } finally {
      setSaving(false);
    }
  }

  return (
    <form className="flex flex-col gap-4" onSubmit={(event) => void onSubmit(event)} noValidate>
      <FeedbackWarning office={office} />
      <p className="text-sm text-neutral-700">{RELEASE_NOTE}</p>
      <Field label="Employer" htmlFor="employer" error={fields["employer.rotationId"]}>
        <Select id="employer" value={employer} onChange={setEmployer} options={employerOptions} />
      </Field>
      {employer === OTHER ? (
        <Field label="Employer name" htmlFor="employer-name" error={fields["employer.name"]}>
          <TextInput id="employer-name" value={otherName} maxLength={MAX_EMPLOYER_NAME} onChange={(event) => setOtherName(event.target.value)} />
        </Field>
      ) : null}
      <Field label="Category" htmlFor="category" error={fields.category}>
        <Select id="category" value={category} onChange={setCategory} options={CATEGORY_OPTIONS} placeholder="Choose one" />
      </Field>
      <Field label="Your feedback" htmlFor="body" hint={`${body.length} / ${MAX_BODY}`} error={fields.body}>
        <Textarea id="body" value={body} maxLength={MAX_BODY} onChange={(event) => setBody(event.target.value)} />
      </Field>
      <Checkbox id="show-name" label={SHOW_NAME_LABEL} checked={showName} onChange={(event) => setShowName(event.target.checked)} />
      {error ? <ErrorNote>{error}</ErrorNote> : null}
      {sent ? <p role="status" className="text-sm font-medium text-emerald-800">Sent. You can see it below.</p> : null}
      <Button type="submit" disabled={saving} className="w-full sm:w-auto">
        {saving ? "Sending…" : "Send feedback"}
      </Button>
    </form>
  );
}
