import { readFileSync } from "node:fs";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";

vi.mock("next/navigation", async (importOriginal) => ({
  ...(await importOriginal<typeof import("next/navigation")>()),
  useRouter: () => ({ push() {}, refresh() {} }),
}));

import { AdvisorFeedbackPage } from "@/features/coop-feedback/components/advisor-feedback";
import { CoopFeedbackForm, FeedbackWarning } from "@/features/coop-feedback/components/coop-feedback-form";
import { MyCoopFeedback, ShowNameControl } from "@/features/coop-feedback/components/my-coop-feedback";
import { coopOfficeFor, UC_COOP_OFFICE_URL } from "@/features/coop-feedback/copy";
import { RotationCard } from "@/features/review/components/rotation-card";

const ROTATION = "66666666-6666-4666-8666-666666666666";
const uc = coopOfficeFor("mail.uc.edu");

describe("the form's warning (D3, R2)", () => {
  it("names UC's co-op office with its link, the co-op adviser and 911", () => {
    const html = renderToStaticMarkup(<FeedbackWarning office={uc} />);
    expect(html).toContain(`href="${UC_COOP_OFFICE_URL}"`);
    expect(UC_COOP_OFFICE_URL).toBe("https://www.uc.edu/careereducation/about.html");
    expect(html).toContain("UC&#x27;s co-op office (Experience-Based Learning and Career Education)");
    expect(html).toContain("Your advisor won&#x27;t see your name unless you tick the box. Details you write could still identify you.");
    expect(html).toContain("or your co-op adviser directly. In an emergency, call 911.");
  });

  it("a school Swervly has no office for gets plain text, no wrong link", () => {
    const html = renderToStaticMarkup(<FeedbackWarning office={coopOfficeFor("osu.edu")} />);
    expect(html).not.toContain("href=");
    expect(html).toContain("your school&#x27;s co-op office");
  });

  it("the form shows the warning, the weekly-batch note and the show-name box, unticked", () => {
    const html = renderToStaticMarkup(<CoopFeedbackForm coops={[{ rotationId: ROTATION, employerName: "Medtronic" }]} office={uc} />);
    expect(html).toContain("In an emergency, call 911.");
    expect(html).toContain("weekly batches");
    expect(html).toContain("Show my name (my school email) to my advisor");
    expect(html).not.toMatch(/type="checkbox"[^>]*checked/);
    expect(html).toContain("Other employer");
  });
});

describe("the student's own list", () => {
  it("an item an advisor hid says 'Hidden by an advisor'", () => {
    const html = renderToStaticMarkup(
      <MyCoopFeedback
        items={[
          { id: "a", employerName: "Medtronic", category: "safety", body: "Hidden one", showName: false, hidden: true, locked: false, sentLabel: "Sent December 2026" },
          { id: "b", employerName: "GE", category: "pay", body: "Visible one", showName: true, hidden: false, locked: false, sentLabel: "Sent November 2026" },
        ]}
      />,
    );
    expect(html.match(/Hidden by an advisor/g)).toHaveLength(1);
    expect(html.indexOf("Hidden by an advisor")).toBeLessThan(html.indexOf("Visible one"));
    expect(html).toContain("With your school email");
    expect(html).toContain("Anonymous");
  });
});

describe("a released anonymous item in the student's list", () => {
  it("says it is locked after the weekly release and how to change it", () => {
    const html = renderToStaticMarkup(
      <MyCoopFeedback items={[{ id: "r", employerName: "Medtronic", category: "workload", body: "Sent", showName: false, hidden: false, locked: true, sentLabel: "Sent October 2026" }]} />,
    );
    expect(html).toContain("Locked after the weekly release: delete it and send a new one to change it.");
  });
});

describe("the advisor page", () => {
  it("shows the waiting line without names or per-employer counts, and 'Anonymous' for unsigned items", () => {
    const html = renderToStaticMarkup(
      <AdvisorFeedbackPage
        view={{ waitingEmployers: 2, groups: [{ employerName: "Medtronic", items: [{ id: "x", category: "workload", body: "Long hours", when: "last_12_months" }] }] }}
      />,
    );
    expect(html).toContain("Feedback for 2 employers is waiting for more responses.");
    expect(renderToStaticMarkup(<AdvisorFeedbackPage view={{ waitingEmployers: 1, groups: [] }} />)).toContain("Feedback for 1 employer is waiting for more responses.");
    expect(html).toContain("Last 12 months");
    expect(html).toContain("Anonymous");
  });
});

describe("ways to reach the form", () => {
  it("each co-op card links to the form with that co-op", () => {
    const html = renderToStaticMarkup(
      <RotationCard
        rotation={{
          id: ROTATION,
          employerId: "e",
          roleTitle: "Intern",
          termSeason: "fall",
          termYear: 2025,
          rotationNumber: 1,
          payHourly: null,
          roleType: "design",
          wouldReturn: "yes",
          employer: { id: "e", name: "Medtronic" },
          review: { enjoyment: 4, learning: 4, mentorship: 4, clarityGained: 4, skillsUsed: [], freeText: null, shareFreeText: false },
        } as never}
      />,
    );
    expect(html).toContain(`href="/coop-feedback?rotation=${ROTATION}"`);
    expect(html).toContain("Send anonymous feedback");
  });

  it("the co-op review form and Settings link to the form", () => {
    expect(readFileSync("src/features/review/components/review-form.tsx", "utf8")).toMatch(/ROUTES\.coopFeedback[\s\S]{0,200}Send anonymous feedback/);
    expect(readFileSync("src/app/(app)/settings/page.tsx", "utf8")).toContain("href={ROUTES.coopFeedback}");
  });
});

describe("'show my name' only goes one way in the edit form (MAJ3)", () => {
  const base = { id: "s", employerName: "Medtronic", category: "workload" as const, body: "Text", hidden: false, locked: false, sentLabel: "Sent October 2026" };

  it("an item with the name shown has no box to untick, only how to undo it", () => {
    const html = renderToStaticMarkup(<ShowNameControl item={{ ...base, showName: true }} checked onChange={() => {}} />);
    expect(html).not.toContain('type="checkbox"');
    expect(html).toContain("Your name stays on this feedback. Delete it and send a new one.");
  });

  it("an anonymous item still offers the box", () => {
    const html = renderToStaticMarkup(<ShowNameControl item={{ ...base, showName: false }} checked={false} onChange={() => {}} />);
    expect(html).toContain('type="checkbox"');
    expect(html).toContain("Show my name (my school email) to my advisor");
  });

  it("the old 'Advisors may already have seen your email.' note is gone", () => {
    const sources = ["src/features/coop-feedback/copy.ts", "src/features/coop-feedback/components/my-coop-feedback.tsx"].map((path) => readFileSync(path, "utf8")).join("\n");
    expect(sources).not.toContain("SHOW_NAME_OFF_NOTE");
    expect(sources).not.toContain("Advisors may already have seen your email.");
  });
});
