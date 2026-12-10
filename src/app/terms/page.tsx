import Link from "next/link";
import { PageShell } from "@/components/ui";
import { PRIVACY_POLICY_UPDATED } from "@/features/privacy/policy-version";
import { ROUTES } from "@/lib/constants";

export const metadata = { title: "Terms of Use" };

const linkClass =
  "font-semibold text-neutral-900 underline underline-offset-2 hover:text-neutral-700 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent focus-visible:ring-offset-2";

/**
 * Terms of Use (privacy version 5, P3). Draft for the lawyer to edit. Agreeing to these and to
 * /privacy is one agreement, versioned by PRIVACY_POLICY_VERSION. Public, like /privacy.
 */
export default function TermsPage() {
  return (
    <PageShell title="Terms of Use">
      <article className="flex flex-col gap-5 text-base leading-relaxed text-neutral-800">
        <header className="flex flex-col gap-1 text-sm text-neutral-600">
          <p>
            <span className="font-medium text-neutral-900">Last updated:</span> {PRIVACY_POLICY_UPDATED}
          </p>
          <p>
            <span className="font-medium text-neutral-900">Contact:</span>{" "}
            <a className={linkClass} href="mailto:support@swervly.com">
              support@swervly.com
            </a>
          </p>
        </header>

        <section className="flex flex-col gap-2">
          <h2 className="text-lg font-semibold text-neutral-900">Agreeing to these terms</h2>
          <p>
            Swervly is a career exploration and co-op reflection service for students with an email address that
            ends in .edu. It is not affiliated with or endorsed by any university. To use Swervly you must agree to
            these Terms and to the{" "}
            <Link className={linkClass} href={ROUTES.privacy}>
              Privacy Policy
            </Link>
            . When either changes in a way that affects you, we ask you to agree again before you keep using
            Swervly. If you don&apos;t agree, you can still download your data and delete your account, and nothing
            else.
          </p>
        </section>

        <section className="flex flex-col gap-2">
          <h2 className="text-lg font-semibold text-neutral-900">Your school&apos;s advisors</h2>
          <p>
            If your school uses Swervly, your school&apos;s co-op advisors may be given access to everything in your
            Swervly account, with your name, as the Privacy Policy describes. When anonymous co-op feedback is
            available, it will reach them without your name unless you choose to show it, and only after at least
            three students have sent feedback about the same employer. Feedback you send to Swervly is seen only by the Swervly team. For
            urgent or safety issues at a co-op, contact your school&apos;s co-op office directly.
          </p>
        </section>

        <section className="flex flex-col gap-2">
          <h2 className="text-lg font-semibold text-neutral-900">AI features</h2>
          <p>
            When they are available, some features will use AI models, through OpenRouter, to suggest projects,
            adjust schedules, coach you and write resume bullet points. What an AI writes can be wrong or
            incomplete. Check it before you rely on
            it, and only put on a resume what you actually did. AI features will have usage limits.
          </p>
        </section>

        <section className="flex flex-col gap-2">
          <h2 className="text-lg font-semibold text-neutral-900">What you agree to do</h2>
          <ul className="grid list-disc gap-1 pl-5">
            <li>Sign in only as yourself, with your own school email.</li>
            <li>Write reviews and feedback honestly, about co-ops you actually did.</li>
            <li>Not post anyone else&apos;s private information, threats, harassment or spam.</li>
            <li>Not try to find out who wrote anonymous feedback or reviews.</li>
            <li>Not try to get around access checks or usage limits, or reach other people&apos;s data.</li>
          </ul>
          <p>
            We may hide content or close an account that breaks these terms.
          </p>
        </section>

        <section className="flex flex-col gap-2">
          <h2 className="text-lg font-semibold text-neutral-900">No guarantees</h2>
          <p>
            Swervly offers suggestions, not career, legal or medical advice. Ratings, company information and AI
            suggestions come from students and public sources and can be wrong or out of date. Swervly is provided
            as it is, and we may change or stop features.
          </p>
        </section>

        <section className="flex flex-col gap-2">
          <h2 className="text-lg font-semibold text-neutral-900">Leaving</h2>
          <p>
            You can download your data and delete your account at any time in Settings, or on the update screen
            when we ask you to agree to new terms. Questions go to{" "}
            <a className={linkClass} href="mailto:support@swervly.com">
              support@swervly.com
            </a>
            .
          </p>
        </section>
      </article>
    </PageShell>
  );
}
