import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { ADVISOR_VISIBILITY_NOTICE } from "@/features/advisors/notice";
import { WeeklyPlan } from "@/features/action/weekly-ui";
import type { WeeklyPlanView } from "@/features/action/weekly-types";

const view: WeeklyPlanView = {
  planId: "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbb1",
  title: "Campus build",
  safetyNote: "Ask before you borrow a tool.",
  currentWeek: 1,
  hoursPerWeek: 4,
  totalWeeks: 2,
  budgetUsd: 25,
  dueCheckin: null,
  offers: [],
  checkedInWeeks: [],
  messages: [],
  capReached: false,
  weeks: [
    {
      weekNumber: 1,
      goal: "Finish the first piece.",
      tasks: [
        { id: "task-1", title: "Set up the work", status: "done", kind: "core", hours: 2 },
        { id: "task-2", title: "Run an extra trial", status: "todo", kind: "stretch", hours: 0.4 },
      ],
    },
    {
      weekNumber: 2,
      goal: "Finish the last piece.",
      tasks: [{ id: "task-3", title: "Check the last result", status: "todo", kind: "core", hours: 2 }],
    },
  ],
};

describe("weekly plan view", () => {
  it("shows this week's goal, a stretch task, a progress bar, and a collapsed later week", () => {
    const html = renderToStaticMarkup(<WeeklyPlan initial={view} />);
    expect(html).toContain("Finish the first piece.");
    expect(html).toContain("Stretch");
    expect(html).toContain('role="progressbar"');
    expect(html).toContain("<details");
    expect(html).toContain("Week 2: Finish the last piece.");
    expect(html).toContain('type="checkbox"');
    expect(html).toContain(ADVISOR_VISIBILITY_NOTICE);
    expect(html).toContain("Change my timeframe");
    expect(html).not.toMatch(/min-w-\[(?:[4-9]\d\d|\d{4,})px\]/);
  });
});
