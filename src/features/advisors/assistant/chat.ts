import "server-only";
import { randomUUID } from "node:crypto";
import type { User } from "@/db/schema";
import { createAdvisorTools } from "@/features/advisors/assistant/tools";
import type { ApprovedAdvisor } from "@/features/advisors/server";
import { aiStream } from "@/lib/ai/client";
import { MAX_MESSAGE_CHARS } from "@/lib/ai/caps";
import { AiInputTooLargeError } from "@/lib/ai/errors";
import { wrapAsData } from "@/lib/ai/prompt";
import { composeAdvisorAnswer, type ToolFact } from "./answer";
import { ADVISOR_ASSISTANT_SYSTEM } from "./prompt";
import { insertAdvisorChatMessage, loadAdvisorAssistant, loadThreadRows } from "./store";
import type { AdvisorChatSnapshot } from "./types";

function assistantForModel(content: string, toolCalls: unknown): string {
  if (typeof toolCalls !== "object" || toolCalls === null || !("counted" in toolCalls)) return content;
  const counted = toolCalls.counted;
  return typeof counted === "string" && counted.length > 0 ? `${content}\n${counted}` : content;
}

/**
 * One advisor question. The user id and school id written on each row come from the
 * approved-advisor check. Tool input is not a school. The model sees the question as data.
 */
export async function answerAdvisor(input: {
  user: User;
  advisor: ApprovedAdvisor;
  threadId?: string;
  message: string;
  abortSignal?: AbortSignal;
}): Promise<AdvisorChatSnapshot> {
  const wrapped = wrapAsData("advisor_question", input.message);
  if (wrapped.length > MAX_MESSAGE_CHARS) throw new AiInputTooLargeError();

  const threadId = input.threadId ?? randomUUID();
  const askedAt = new Date();
  await insertAdvisorChatMessage({
    advisorUserId: input.advisor.userId,
    schoolId: input.advisor.school.id,
    threadId,
    role: "user",
    content: input.message,
    toolCalls: null,
    createdAt: askedAt,
  });

  const prior = await loadThreadRows(input.advisor.userId, threadId);
  const messages: { role: "user" | "assistant"; content: string }[] = [];
  for (const row of prior) {
    if (row.role === "user") {
      messages.push({ role: "user", content: wrapAsData("advisor_question", row.content) });
    } else if (row.role === "assistant") {
      messages.push({ role: "assistant", content: assistantForModel(row.content, row.toolCalls) });
    }
  }

  const result = await aiStream({
    feature: "advisor_chat",
    userId: input.advisor.userId,
    system: ADVISOR_ASSISTANT_SYSTEM,
    messages,
    tools: createAdvisorTools(input.user),
    abortSignal: input.abortSignal,
  });
  const [modelText, toolResults] = await Promise.all([result.text, result.toolResults]);
  const facts: ToolFact[] = toolResults.map((item) => ({
    toolName: item.toolName,
    input: item.input,
    output: item.output,
  }));
  const answer = composeAdvisorAnswer(input.message, modelText, facts);
  await insertAdvisorChatMessage({
    advisorUserId: input.advisor.userId,
    schoolId: input.advisor.school.id,
    threadId,
    role: "assistant",
    content: answer.text,
    toolCalls: { counted: answer.counted, refusal: answer.refusal, view: answer.view },
    createdAt: new Date(askedAt.getTime() + 1),
  });
  return loadAdvisorAssistant(input.advisor);
}
