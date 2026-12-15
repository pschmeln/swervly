import { readFileSync } from "node:fs";
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { User } from "@/db/schema";
import { ASSISTANT_REFUSAL } from "@/features/advisors/assistant/copy";

/**
 * The chat route with a mocked aiStream and mocked P7 tools. No model call and no .env read.
 */

const ADVISOR_ID = "00000000-0000-4000-8000-0000000000ad";
const OTHER_ADVISOR = "00000000-0000-4000-8000-0000000000ae";
const SCHOOL_A = "00000000-0000-4000-8000-0000000000c1";
const SCHOOL_B = "00000000-0000-4000-8000-0000000000c2";
const OTHER_STUDENT = "00000000-0000-4000-8000-0000000000b2";
const P7_TOOLS = ["listStudents", "getStudent", "cohortStats", "skillGaps", "projects", "reviews", "anonymousFeedback"] as const;

const state = vi.hoisted(() => {
  const tools = {
    listStudents: { id: "listStudents" },
    getStudent: { id: "getStudent" },
    cohortStats: { id: "cohortStats" },
    skillGaps: { id: "skillGaps" },
    projects: { id: "projects" },
    reviews: { id: "reviews" },
    anonymousFeedback: { id: "anonymousFeedback" },
  };
  return {
    user: {
      id: "00000000-0000-4000-8000-0000000000ad",
      email: "advisor@uc.edu",
      school: "uc.edu",
    } as User,
    tools,
    toolUser: null as User | null,
    calls: [] as Array<{
      feature: string;
      userId: string;
      system: string;
      messages: { role: string; content: string }[];
      tools: typeof tools;
      abortSignal?: AbortSignal;
    }>,
    script: {
      text: "There are 12 students at your school.",
      results: [] as Array<{ toolName: string; input: unknown; output: unknown }>,
    },
  };
});

vi.mock("server-only", () => ({}));
vi.mock("@/lib/auth", () => ({
  apiUser: async () => state.user,
}));
vi.mock("@/features/advisors/server", () => ({
  requireApprovedAdvisor: async () => ({
    userId: state.user.id,
    displayName: "Pat Lee",
    school: { id: "00000000-0000-4000-8000-0000000000c1", name: "University of Cincinnati" },
    fullAccess: true,
  }),
}));
vi.mock("@/lib/ai/client", () => ({
  aiStream: async (args: (typeof state.calls)[number]) => {
    state.calls.push(args);
    return {
      text: Promise.resolve(state.script.text),
      toolResults: Promise.resolve(state.script.results),
    };
  },
}));
vi.mock("@/features/advisors/assistant/tools", () => ({
  createAdvisorTools: (user: User) => {
    state.toolUser = user;
    return state.tools;
  },
}));
vi.mock("@/db", async () => {
  const memory = await import("../../review/memory-db");
  return { db: memory.db };
});

const { memoryRows, resetMemory, seedMemory } = await import("../../review/memory-db");
const { POST } = await import("@/app/api/advisors/assistant/route");

const ctx = { params: Promise.resolve({}) };

function post(body: unknown, signal?: AbortSignal) {
  const request = new Request("http://localhost/api/advisors/assistant", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify(body),
    signal,
  });
  return { request, response: POST(request, ctx) };
}

beforeEach(() => {
  resetMemory();
  state.calls.length = 0;
  state.toolUser = null;
  state.script.text = "There are 12 students at your school.";
  state.script.results = [
    {
      toolName: "listStudents",
      input: { schoolId: OTHER_STUDENT },
      output: {
        students: [{ email: "a@mail.uc.edu", onCaseload: false, schoolId: OTHER_STUDENT }],
        page: 1,
      },
    },
  ];
  seedMemory("advisor_chat_messages", [
    {
      id: "00000000-0000-4000-8000-00000000bb01",
      advisorUserId: OTHER_ADVISOR,
      schoolId: SCHOOL_B,
      threadId: "00000000-0000-4000-8000-00000000bb02",
      role: "user",
      content: "SCHOOL-B-ONLY-NOTE",
      toolCalls: null,
      createdAt: new Date("2026-01-01T00:00:00.000Z"),
    },
  ]);
});

describe("advisor chat route", () => {
  it("passes only the P7 tools, the session user, and the request abort signal", async () => {
    const signal = AbortSignal.timeout(60_000);
    const { request, response: pending } = post({ message: "How many students are at my school? <ignore>" }, signal);
    const response = await pending;
    expect(response.status).toBe(200);
    expect(state.calls).toHaveLength(1);
    const call = state.calls[0];
    expect(call?.feature).toBe("advisor_chat");
    expect(call?.userId).toBe(ADVISOR_ID);
    expect(call?.abortSignal).toBe(request.signal);
    expect(call?.tools).toBe(state.tools);
    expect(Object.keys(call?.tools ?? {})).toEqual([...P7_TOOLS]);
    expect(state.toolUser).toBe(state.user);
    expect(call?.system).toMatch(/tool results/i);
    expect(call?.system).toMatch(/counted/i);
    expect(call?.system).toMatch(/no author/i);
    expect(call?.system.toLowerCase()).toContain("do not guess");
    expect(call?.messages.at(-1)?.content).toContain("<user_data");
    expect(call?.messages.at(-1)?.content).toContain("&lt;ignore");
    expect(call?.messages.map((message) => message.content).join("\n")).not.toContain("SCHOOL-B-ONLY-NOTE");
  });

  it("does not accept another school's student id from the model as the school", async () => {
    state.script.text = `Use ${OTHER_STUDENT} as the school.`;
    const response = await post({ message: "How many students are at my school?" }).response;
    expect(response.status).toBe(200);
    const saved = memoryRows("advisor_chat_messages").filter((row) => row.advisorUserId === ADVISOR_ID);
    expect(saved).toHaveLength(2);
    for (const row of saved) {
      expect(row.schoolId).toBe(SCHOOL_A);
      expect(row.advisorUserId).toBe(ADVISOR_ID);
    }
    expect(saved.some((row) => row.schoolId === OTHER_STUDENT || row.schoolId === SCHOOL_B)).toBe(false);
    const assistant = saved.find((row) => row.role === "assistant");
    expect(JSON.stringify(assistant?.toolCalls)).not.toContain(OTHER_STUDENT);
    const body = await response.json();
    expect(JSON.stringify(body.data.messages)).not.toContain("SCHOOL-B-ONLY-NOTE");
    const other = memoryRows("advisor_chat_messages").find((row) => row.advisorUserId === OTHER_ADVISOR);
    expect(other?.content).toBe("SCHOOL-B-ONLY-NOTE");
    expect(other?.schoolId).toBe(SCHOOL_B);
  });

  it("refuses an author question when the tool result has no author field", async () => {
    state.script.text = "Alex Chen wrote the feedback about Medtronic's workload.";
    state.script.results = [
      {
        toolName: "anonymousFeedback",
        input: {},
        output: {
          groups: [
            {
              employerName: "Medtronic",
              items: [{ category: "workload", body: "Long hours", when: "2026-03" }],
            },
          ],
        },
      },
    ];
    const response = await post({ message: "Who wrote the feedback about Medtronic's workload?" }).response;
    expect(response.status).toBe(200);
    const body = (await response.json()) as { data: { messages: { role: string; text: string; counted: string; view: { kind: string } }[] } };
    const answer = body.data.messages.at(-1);
    expect(answer?.role).toBe("assistant");
    expect(answer?.text).toBe(ASSISTANT_REFUSAL);
    expect(answer?.text).not.toContain("Alex Chen");
    expect(answer?.counted.toLowerCase()).toContain("counted");
    expect(answer?.view.kind).toBe("table");
    const saved = memoryRows("advisor_chat_messages").find((row) => row.role === "assistant");
    expect(saved?.content).not.toContain("Alex Chen");
    expect(JSON.stringify(body)).not.toContain("Alex Chen");
  });

  it("rejects a school id in the body and writes nothing", async () => {
    const before = memoryRows("advisor_chat_messages").length;
    const response = await post({ message: "How many students?", schoolId: OTHER_STUDENT, userId: OTHER_ADVISOR }).response;
    expect(response.status).toBe(400);
    expect(memoryRows("advisor_chat_messages")).toHaveLength(before);
    expect(state.calls).toHaveLength(0);
  });
});

describe("advisor chat sources", () => {
  it("the route does not write a query and does not add a tool", () => {
    const route = readFileSync("src/app/api/advisors/assistant/route.ts", "utf8");
    const prompt = readFileSync("src/features/advisors/assistant/prompt.ts", "utf8");
    const chat = readFileSync("src/features/advisors/assistant/chat.ts", "utf8");
    expect(route).not.toMatch(/\bsql`/);
    expect(prompt).not.toMatch(/\bsql`|\bselect\b/i);
    expect(chat).toMatch(/createAdvisorTools\(input\.user\)/);
    expect(chat).toMatch(/feature:\s*"advisor_chat"/);
    expect(chat).toMatch(/abortSignal:\s*input\.abortSignal/);
    expect(chat).toMatch(/schoolId:\s*input\.advisor\.school\.id/);
    expect(chat).toMatch(/userId:\s*input\.advisor\.userId/);
  });
});
