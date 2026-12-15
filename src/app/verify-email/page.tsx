import { SignOutButton } from "@clerk/nextjs";
import { Suspense } from "react";
import { PageShell } from "@/components/ui";

export const VERIFY_EMAIL_HEADING = "Verify your email first";

export const VERIFY_EMAIL_COPY =
  "Finish verifying your university email with the code we sent, then sign in again.";

export default function VerifyEmailPage() {
  return (
    <PageShell>
      <h1 className="text-2xl font-semibold tracking-tight">{VERIFY_EMAIL_HEADING}</h1>
      <p className="text-lg leading-7">{VERIFY_EMAIL_COPY}</p>
      <Suspense>
        <SignOutButton>
          <button
            type="button"
            className="inline-flex min-h-12 items-center justify-center rounded-full bg-ink px-5 text-base font-semibold text-white focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent focus-visible:ring-offset-2"
          >
            Sign out
          </button>
        </SignOutButton>
      </Suspense>
    </PageShell>
  );
}
