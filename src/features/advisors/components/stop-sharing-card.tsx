"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import { Button, Card, ErrorNote } from "@/components/ui";
import { sendCommunity } from "@/features/community/components/api";
import { ROUTES } from "@/lib/constants";

export const STOP_SHARING_LINE =
  "You chose to share your details with your school's advisors. You can stop now, whether or not you agree.";

/** Agree screen (P3, M6): shown only while the student has a live grant from the old opt-in. */
export function StopSharingCard() {
  const router = useRouter();
  const [pending, setPending] = useState(false);
  const [stopped, setStopped] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function stop() {
    if (pending) return;
    setPending(true);
    setError(null);
    const result = await sendCommunity(ROUTES.advisorStopSharing, "POST", { stop: true });
    setPending(false);
    if (!result.ok) return setError(result.error.message);
    setStopped(true);
    router.refresh();
  }

  return (
    <Card>
      <h2 className="text-lg font-semibold">Sharing with your school&apos;s advisors</h2>
      {stopped ? (
        <p className="mt-2 text-ink-2" role="status">You stopped sharing. Advisors can&apos;t open your details any more.</p>
      ) : (
        <>
          <p className="mt-2 text-ink-2">{STOP_SHARING_LINE}</p>
          <div className="mt-3">
            <Button type="button" variant="secondary" className="w-full sm:w-auto" disabled={pending} onClick={() => void stop()}>
              {pending ? "Stopping…" : "Stop sharing with advisors"}
            </Button>
          </div>
        </>
      )}
      {error ? <ErrorNote>{error}</ErrorNote> : null}
    </Card>
  );
}
