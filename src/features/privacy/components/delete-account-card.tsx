"use client";

import { useClerk } from "@clerk/nextjs";
import { useRef, useState } from "react";
import { Button, Card, Field, TextInput } from "@/components/ui";
import { readApiResponse } from "@/features/profile/components/api";
import { ROUTES } from "@/lib/constants";

export const DELETE_CONFIRM = "DELETE";

/**
 * Delete-my-account control, shared by Settings and the agree screen (L5: a student who doesn't
 * agree to the current terms can still delete their account). DELETE /api/account lets an outdated
 * policy through for this reason.
 */
export function DeleteAccountCard() {
  const { signOut } = useClerk();
  const deleteRef = useRef(false);
  const [confirm, setConfirm] = useState("");
  const [deleting, setDeleting] = useState(false);
  const [deleteError, setDeleteError] = useState<string | null>(null);

  async function deleteAccount() {
    if (deleteRef.current || confirm.trim() !== DELETE_CONFIRM) return;
    deleteRef.current = true;
    setDeleting(true);
    setDeleteError(null);
    try {
      const response = await fetch(ROUTES.account, {
        method: "DELETE",
        headers: { accept: "application/json", "content-type": "application/json" },
        body: JSON.stringify({ confirm: DELETE_CONFIRM }),
        cache: "no-store",
      });
      let payload: unknown = null;
      try {
        payload = await response.json();
      } catch {
        payload = null;
      }
      const parsed = readApiResponse<unknown>(payload);
      if (!response.ok || !parsed || !parsed.ok) {
        const message =
          parsed && !parsed.ok
            ? (parsed.error.fields?.confirm ?? parsed.error.message)
            : "Something went wrong.";
        setDeleteError(message);
        deleteRef.current = false;
        setDeleting(false);
        return;
      }
      await signOut({ redirectUrl: ROUTES.landing });
    } catch {
      setDeleteError("Something went wrong.");
      deleteRef.current = false;
      setDeleting(false);
    }
  }

  return (
    <Card>
      <h2 className="text-lg font-semibold">Delete my account</h2>
      <p id="delete-account-explanation" className="mt-1 text-neutral-700">
        Deleting your account removes your profile, quiz answers, co-ops and internships, and reviews.
        Your sign-in is removed as well. This cannot be undone.
      </p>
      <form
        className="mt-4 grid gap-4"
        noValidate
        onSubmit={(event) => {
          event.preventDefault();
          void deleteAccount();
        }}
      >
        <Field label="Type DELETE to confirm" htmlFor="confirmDelete" error={deleteError ?? undefined}>
          <TextInput
            id="confirmDelete"
            name="confirmDelete"
            value={confirm}
            autoComplete="off"
            autoCapitalize="off"
            spellCheck={false}
            placeholder="DELETE"
            aria-describedby="delete-account-explanation"
            disabled={deleting}
            onChange={(event) => {
              setConfirm(event.target.value);
              setDeleteError(null);
            }}
          />
        </Field>
        <Button
          type="submit"
          variant="secondary"
          className="w-full sm:w-auto"
          disabled={deleting || confirm.trim() !== DELETE_CONFIRM}
        >
          {deleting ? "Deleting…" : "Delete my account"}
        </Button>
      </form>
    </Card>
  );
}
