import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { AdvisorAssistantChat } from "@/features/advisors/components/advisor-assistant";
import type { AdvisorChatSnapshot } from "@/features/advisors/assistant/types";

const snapshot: AdvisorChatSnapshot = {
  threadId: "00000000-0000-4000-8000-0000000000aa",
  messages: [
    { id: "user-1", role: "user", text: "How do counts break down by major?", counted: null, view: null },
    {
      id: "assistant-1",
      role: "assistant",
      text: "Computer science is the largest group.",
      counted: "Counted 2 groups.",
      view: {
        kind: "chart",
        columns: ["Group", "Value", "Students"],
        rows: [
          ["Computer Science", "12", "12"],
          ["Mechanical Engineering", "4", "4"],
        ],
      },
    },
    {
      id: "assistant-2",
      role: "assistant",
      text: "I can't say who wrote that. The tool result has no author, so I won't guess.",
      counted: "Counted the tool result. It has no author field.",
      view: { kind: "table", columns: ["Result"], rows: [["No author in the tool result"]] },
    },
  ],
};

describe("advisor assistant screen", () => {
  it("shows the text, a chart, a table, the counted line, and a CSV download", () => {
    const html = renderToStaticMarkup(<AdvisorAssistantChat initial={snapshot} />);
    expect(html).toContain("Computer science is the largest group.");
    expect(html).toContain("Computer Science");
    expect(html).toContain("Counted 2 groups.");
    expect(html).toContain("No author in the tool result");
    expect(html).toContain("Counted the tool result. It has no author field.");
    expect(html).toContain("Download CSV");
    expect(html).toContain("overflow-x-auto");
    expect(html).toContain("w-full");
    expect(html).toContain("advisor-question");
  });
});
