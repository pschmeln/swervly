import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { ProjectFinish } from "@/features/action/complete-ui";
import type { ProjectFinishState } from "@/features/action/complete";
import { PlanSetup } from "@/features/action/setup-ui";
import type { PlanSetupView } from "@/features/action/setup-rules";
import { SERVICE_FEEDBACK_NOTICE } from "@/features/advisors/notice";

const PLAN = "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbb1";

function state(partial: Partial<NonNullable<ProjectFinishState["active"]>>): ProjectFinishState {
  return {
    active: {
      planId: PLAN,
      title: "Campus build",
      completed: false,
      built: "",
      measured: "",
      hardest: "",
      link: "",
      bullets: [],
      feedback: "open",
      ...partial,
    },
    past: [
      {
        planId: "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaa1",
        title: "Earlier build",
        completedAt: "2026-03-01T00:00:00.000Z",
        bullets: ["Shaped the earlier jig."],
      },
    ],
  };
}

function wideMin(html: string): string[] {
  return [...html.matchAll(/min-w-\[[^\]]+\]/g)]
    .map((match) => match[0])
    .filter((token) => {
      const px = /min-w-\[(\d+)px\]/.exec(token);
      if (px) return Number(px[1]) >= 400;
      const rem = /min-w-\[(\d+)rem\]/.exec(token);
      if (rem) return Number(rem[1]) >= 24;
      return false;
    });
}

describe("project finish screen", () => {
  it("asks the four finish questions", () => {
    const html = renderToStaticMarkup(<ProjectFinish initial={state({})} />);
    expect(html).toContain("Finish project");
    expect(html).toContain("What you built");
    expect(html).toContain("A result or a number you measured");
    expect(html).toContain("The hardest part and how you solved it");
    expect(html).toContain("A link");
    expect(html).not.toContain("Help us improve Swervly");
    expect(wideMin(html)).toEqual([]);
  });

  it("shows editable bullets, the feedback card, and the next project after bullets exist", () => {
    const waiting = renderToStaticMarkup(
      <ProjectFinish
        initial={state({
          completed: true,
          built: "A jig",
          measured: "12 parts",
          hardest: "The clamp",
          bullets: [],
        })}
      />,
    );
    expect(waiting).toContain("Write resume bullets");
    expect(waiting).not.toContain("Help us improve Swervly");

    const html = renderToStaticMarkup(
      <ProjectFinish
        initial={state({
          completed: true,
          built: "A jig",
          measured: "12 parts",
          hardest: "The clamp",
          bullets: ["Shaped the jig.", "Checked the fit.", "Wrote the notes."],
        })}
      />,
    );
    expect(html).toContain("Copy all");
    expect(html).toContain("Shaped the jig.");
    expect(html).toContain("Help us improve Swervly");
    expect(html).toContain(SERVICE_FEEDBACK_NOTICE.replaceAll("'", "&#x27;"));
    expect(html).toContain("What worked?");
    expect(html).toContain("What should we change?");
    expect(html).toContain("OK to contact me");
    expect(html).toContain("Start your next project");
    expect(html).toContain("Earlier build");
    expect(html).toContain("Shaped the earlier jig.");
    expect(wideMin(html)).toEqual([]);
  });

  it("opens setup step 2 with the saved timeframe", () => {
    const initial: PlanSetupView = {
      available: true,
      direction: { nodeId: "occ:onet:17-2141.00", title: "Mechanical Engineers", level: "occupation" },
      draft: { id: PLAN, goalNodeId: "occ:onet:17-2141.00", hoursPerWeek: 4, totalWeeks: 2, budgetUsd: 25 },
      skills: [],
      resumeStep: 3,
      finished: true,
      hasActivePlan: false,
      hasActiveProject: false,
    };
    const html = renderToStaticMarkup(<PlanSetup initial={initial} startStep={2} />);
    expect(html).toContain("Step 2 of 3");
    expect(html).toContain("≈ 8 hours over 2 weeks, up to $25.");

    const blocked = renderToStaticMarkup(<PlanSetup initial={{ ...initial, resumeStep: 1, finished: false }} startStep={2} />);
    expect(blocked).toContain("Step 1 of 3");
  });
});
