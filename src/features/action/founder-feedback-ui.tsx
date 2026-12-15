"use client";

import { useState } from "react";
import { Button, ErrorNote } from "@/components/ui";
import type { FeedbackFilters } from "@/features/action/founder-feedback";
import { ROUTES } from "@/lib/constants";

export function FeedbackCsvButton({ filters }: { filters: FeedbackFilters }) {
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string | null>(null);

  return (
    <div className="grid gap-2">
      <Button
        type="button"
        variant="secondary"
        className="w-full sm:w-auto"
        disabled={pending}
        onClick={() => {
          if (pending) return;
          setPending(true);
          setError(null);
          void fetch(ROUTES.foundersFeedbackApi, {
            method: "POST",
            headers: { accept: "text/csv", "content-type": "application/json" },
            body: JSON.stringify({ ...filters, format: "csv" }),
          })
            .then(async (response) => {
              if (!response.ok) throw new Error("Couldn't download the file.");
              const blob = await response.blob();
              const url = URL.createObjectURL(blob);
              const link = document.createElement("a");
              link.href = url;
              link.download = "swervly-feedback.csv";
              link.click();
              URL.revokeObjectURL(url);
            })
            .catch(() => setError("Couldn't download the file."))
            .finally(() => setPending(false));
        }}
      >
        Download CSV
      </Button>
      {error ? <ErrorNote>{error}</ErrorNote> : null}
    </div>
  );
}
