import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { PlanSetup } from "@/features/action/setup-ui";
import { SKILL_RATING_ANCHORS, type PlanSetupView, type SetupSkillView } from "@/features/action/setup-rules";

function view(partial: Partial<PlanSetupView>): PlanSetupView {
  return {
    available: true,
    direction: null,
    draft: null,
    skills: [],
    resumeStep: 1,
    finished: false,
    hasActivePlan: false,
    hasActiveProject: false,
    ...partial,
  };
}

const math: SetupSkillView = {
  skillId: "onet:2.A.1.e",
  name: "Mathematics",
  family: "Reading, writing and math",
  description: "Using mathematics to solve problems.",
  rating: null,
};

describe("My plan setup screen", () => {
  it("asks for a direction and links Change to Direction", () => {
    const empty = renderToStaticMarkup(<PlanSetup initial={view({})} />);
    expect(empty).toContain("Pick a direction first.");
    expect(empty).toContain('href="/direction"');

    const chosen = renderToStaticMarkup(
      <PlanSetup
        initial={view({
          direction: { nodeId: "occ:onet:17-2141.00", title: "Mechanical Engineers", level: "occupation" },
        })}
      />,
    );
    expect(chosen).toContain("Mechanical Engineers");
    expect(chosen).toContain(">Change<");
    expect(chosen).toContain('href="/direction"');
    expect(chosen).toContain("Step 1 of 3");
    expect(chosen).toContain('role="progressbar"');
  });

  it("shows the timeframe total", () => {
    const html = renderToStaticMarkup(<PlanSetup initial={view({ resumeStep: 2, direction: { nodeId: "occ:onet:17-2141.00", title: "Mechanical Engineers", level: "occupation" } })} />);
    expect(html).toContain("≈ 48 hours over 8 weeks, up to $50.");
    expect(html).toContain("Hours per week");
  });

  it("cannot continue while a skill is unrated", () => {
    const blocked = renderToStaticMarkup(
      <PlanSetup
        initial={view({
          resumeStep: 3,
          direction: { nodeId: "occ:onet:17-2141.00", title: "Mechanical Engineers", level: "occupation" },
          skills: [math, { ...math, skillId: "onet:2.A.1.a", name: "Reading Comprehension", rating: 4 }],
        })}
      />,
    );
    expect(blocked).toContain("Using mathematics to solve problems.");
    expect(blocked).toContain("Reading, writing and math");
    for (const anchor of SKILL_RATING_ANCHORS) expect(blocked).toContain(anchor);
    expect(blocked).toContain("What the numbers mean"); // the five labels, shown once above the skills
    expect(blocked).toContain("min-w-0");
    expect(blocked).toContain('disabled=""');

    const ready = renderToStaticMarkup(
      <PlanSetup
        initial={view({
          resumeStep: 3,
          direction: { nodeId: "occ:onet:17-2141.00", title: "Mechanical Engineers", level: "occupation" },
          skills: [{ ...math, rating: 4 }],
        })}
      />,
    );
    expect(ready).not.toContain('disabled=""');
  });
});
