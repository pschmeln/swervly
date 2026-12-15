import "server-only";
import { randomUUID } from "node:crypto";
import { and, asc, desc, eq } from "drizzle-orm";
import { z } from "zod";
import { db } from "@/db";
import { advisorChatMessages, type User } from "@/db/schema";
import { requireApprovedAdvisor, type ApprovedAdvisor } from "@/features/advisors/server";
import { errorChain } from "@/lib/failure-chain";
import { isUndefinedTable } from "@/lib/db-errors";
import type { AdvisorAnswerView, AdvisorChatMessageView, AdvisorChatSnapshot } from "./types";

const ViewSchema = z.object({
  kind: z.enum(["table", "chart"]),
  columns: z.array(z.string()),
  rows: z.array(z.array(z.string())),
});

const StoredSchema = z.object({
  counted: z.string(),
  refusal: z.boolean(),
  view: ViewSchema,
});

export type AdvisorAssistantState =
  | { kind: "unavailable" }
  | { kind: "ready"; snapshot: AdvisorChatSnapshot };

function messageText(error: unknown): string {
  return errorChain(error)
    .map((part) => (part instanceof Error ? part.message : ""))
    .join("\n");
}

/**
 * True only when this query failed because advisor_chat_messages is not there yet.
 * A missing column, or a different missing table, still fails the page.
 */
export function isMissingAdvisorChatTable(error: unknown): boolean {
  if (!isUndefinedTable(error)) return false;
  const message = messageText(error);
  if (/column\s+"/i.test(message)) return false;
  const named = [...message.matchAll(/relation\s+"([^"]+)"/gi)].map((match) => match[1]?.toLowerCase() ?? "");
  if (named.length > 0 && !named.includes("advisor_chat_messages")) return false;
  return true;
}

type ChatRow = {
  id: string;
  role: string;
  content: string;
  toolCalls: unknown;
};

function presentRow(row: ChatRow): AdvisorChatMessageView[] {
  if (row.role === "user") {
    return [{ id: row.id, role: "user", text: row.content, counted: null, view: null }];
  }
  if (row.role !== "assistant") return [];
  const stored = StoredSchema.safeParse(row.toolCalls);
  if (!stored.success) {
    const view: AdvisorAnswerView = { kind: "table", columns: ["Note"], rows: [["No table was saved."]] };
    return [{ id: row.id, role: "assistant", text: row.content, counted: null, view }];
  }
  return [{
    id: row.id,
    role: "assistant",
    text: row.content,
    counted: stored.data.counted,
    view: stored.data.view,
  }];
}

/** Messages in one thread. The advisor user id is always part of the filter. */
export async function loadThreadRows(advisorUserId: string, threadId: string): Promise<ChatRow[]> {
  return db
    .select({
      id: advisorChatMessages.id,
      role: advisorChatMessages.role,
      content: advisorChatMessages.content,
      toolCalls: advisorChatMessages.toolCalls,
    })
    .from(advisorChatMessages)
    .where(and(eq(advisorChatMessages.advisorUserId, advisorUserId), eq(advisorChatMessages.threadId, threadId)))
    .orderBy(asc(advisorChatMessages.createdAt));
}

/** The signed-in advisor's latest thread. Another advisor's rows are not returned. */
export async function loadAdvisorAssistant(advisor: ApprovedAdvisor): Promise<AdvisorChatSnapshot> {
  const [latest] = await db
    .select({ threadId: advisorChatMessages.threadId })
    .from(advisorChatMessages)
    .where(eq(advisorChatMessages.advisorUserId, advisor.userId))
    .orderBy(desc(advisorChatMessages.createdAt))
    .limit(1);
  if (!latest) return { threadId: null, messages: [] };
  const rows = await loadThreadRows(advisor.userId, latest.threadId);
  return { threadId: latest.threadId, messages: rows.flatMap(presentRow) };
}

export async function advisorAssistantPageState(user: User): Promise<AdvisorAssistantState> {
  const advisor = await requireApprovedAdvisor(user);
  try {
    return { kind: "ready", snapshot: await loadAdvisorAssistant(advisor) };
  } catch (error) {
    if (isMissingAdvisorChatTable(error)) return { kind: "unavailable" };
    throw error;
  }
}

export async function insertAdvisorChatMessage(input: {
  advisorUserId: string;
  schoolId: string;
  threadId: string;
  role: "user" | "assistant";
  content: string;
  toolCalls: unknown;
  createdAt: Date;
}): Promise<void> {
  await db.insert(advisorChatMessages).values({
    id: randomUUID(),
    advisorUserId: input.advisorUserId,
    schoolId: input.schoolId,
    threadId: input.threadId,
    role: input.role,
    content: input.content,
    toolCalls: input.toolCalls,
    createdAt: input.createdAt,
  });
}
