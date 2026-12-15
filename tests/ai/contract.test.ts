import { describe, expect, it, vi } from "vitest";
import {
  getProjectChat,
  getProjectsForUsers,
  getSkillGapCounts,
  getStudentSkills,
} from "@/features/action/read";
import { ADVISOR_VISIBILITY_NOTICE, SERVICE_FEEDBACK_NOTICE } from "@/features/advisors/notice";
import { AI_FEATURES, CAPS, FEATURE_JOB } from "@/lib/ai/caps";
import { MODELS, modelList } from "@/lib/ai/models";

vi.mock("@/db", () => {
  type Chain = {
    from: () => Chain;
    where: () => Chain;
    orderBy: () => Chain;
    limit: () => Chain;
    innerJoin: () => Chain;
    leftJoin: () => Chain;
    then: (
      onfulfilled?: ((value: unknown[]) => unknown) | null,
      onrejected?: ((reason: unknown) => unknown) | null,
    ) => Promise<unknown>;
  };
  const chain: Chain = {
    from: () => chain,
    where: () => chain,
    orderBy: () => chain,
    limit: () => chain,
    innerJoin: () => chain,
    leftJoin: () => chain,
    then: (onfulfilled, onrejected) => Promise.resolve([]).then(onfulfilled, onrejected),
  };
  return { db: { select: () => chain } };
});

describe("notice-strings", () => {
  it("match contract 1c exactly", () => {
    expect(ADVISOR_VISIBILITY_NOTICE).toBe("Your co-op advisor may be given access to this.");
    expect(SERVICE_FEEDBACK_NOTICE).toBe("This goes to the Swervly team only. Your advisor won't see it.");
  });
});

describe("action reads with no rows", () => {
  const id = "11111111-1111-4111-8111-111111111111";
  it("return empty skills, projects, chat, and gap counts", async () => {
    await expect(getStudentSkills(id)).resolves.toEqual({ occupationId: null, skills: [] });
    await expect(getProjectsForUsers([id])).resolves.toEqual([]);
    await expect(getProjectChat(id)).resolves.toEqual([]);
    await expect(getSkillGapCounts([id])).resolves.toEqual([]);
  });
});

describe("models and caps match contract 1a and D7", () => {
  it("lists primary then fallback for each job", () => {
    expect(modelList("project")).toEqual(["anthropic/claude-sonnet-5.5", "moonshotai/kimi-k3.1-pro"]);
    expect(modelList("chat")).toEqual(["anthropic/claude-haiku-5.5", "deepseek/deepseek-v4.1-flash"]);
    expect(modelList("advisor")).toEqual(["anthropic/claude-sonnet-5.5", "x-ai/grok-4.7"]);
  });

  it("has the five features with the D7 numbers", () => {
    expect([...AI_FEATURES]).toEqual(["project_gen", "project_replan", "project_chat", "resume_bullets", "advisor_chat"]);
    expect(Object.fromEntries(AI_FEATURES.map((f) => [f, CAPS[f].limit]))).toEqual({
      project_gen: 5,
      project_replan: 3,
      project_chat: 30,
      resume_bullets: 3,
      advisor_chat: 50,
    });
    expect(CAPS.resume_bullets).toMatchObject({ perScope: true, windowSeconds: null });
  });

  it("maps every feature to an existing job", () => {
    for (const f of AI_FEATURES) expect(MODELS[FEATURE_JOB[f]]).toBeTruthy();
  });
});
