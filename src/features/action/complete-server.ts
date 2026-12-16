/**
 * Finish a project, save resume bullets, and record service feedback for that plan.
 * The user id comes from the session. A plan id in the body must be that student's plan.
 */
import { and, eq } from "drizzle-orm";
import { db } from "@/db";
import { actionPlans, actionSkills, serviceFeedback, studentSkills } from "@/db/schema";
import { isMissingActionRelation, isMissingOptionalActionTable, isUniqueViolation } from "@/features/action/db-errors";
import {
  answersText,
  NEXT_PROJECT_HREF,
  raisedSkillRating,
  RESUME_CAP_MESSAGE,
  stripBulletNumbers,
  type ActiveFinish,
  type CompletionAnswers,
  type FinishInput,
  type PastProject,
  type ProjectFinishState,
  type SaveBulletsInput,
  type ServiceFeedbackInput,
} from "@/features/action/complete";
import { writeResumeBullets } from "@/features/action/resume";
import { OCCUPATION_SKILLS } from "@/content/occupation-skills";
import { directionSkillLinks, skillRecord, occupationIdForDirection } from "@/features/action/setup";
import { isMissingSetupColumn } from "@/features/action/setup-server";
import { ratingValue, wholeNumber } from "@/features/action/setup-rules";
import { loadChosenDirection } from "@/features/direction/chosen";
import { ApiError } from "@/lib/api";
import { AiCapError } from "@/lib/ai/errors";

export type LoadedFinish = { available: false } | { available: true; state: ProjectFinishState };

type FinishRow = {
  id: string;
  status: string;
  kind: string;
  goalNodeId: string;
  goalLevel: string;
  goalTitle: string;
  goalSource: string;
  occupationId: string | null;
  targetSkillIds: string[] | null;
  hoursPerWeek: number | null;
  totalWeeks: number | null;
  budgetUsd: number | null;
  summary: string | null;
  why: string | null;
  deliverable: string | null;
  completion: unknown;
  proofUrl: string | null;
  resumeBullets: unknown;
  completedAt: Date | null;
  feedbackDismissedAt: Date | null;
};

function finishHidden(error: unknown): boolean {
  return isMissingSetupColumn(error) || isMissingOptionalActionTable(error) || isMissingActionRelation(error);
}

function unavailable(error: unknown): never {
  if (finishHidden(error)) {
    throw new ApiError(503, "action_unavailable", "Finishing a project is not available on this database yet.");
  }
  throw error;
}

function textOrEmpty(value: unknown): string {
  return typeof value === "string" ? value : "";
}

function readAnswers(completion: unknown, proofUrl: string | null): CompletionAnswers {
  const record = completion && typeof completion === "object" ? (completion as Record<string, unknown>) : {};
  return {
    built: textOrEmpty(record.built),
    measured: textOrEmpty(record.measured),
    hardest: textOrEmpty(record.hardest),
    link: proofUrl ?? "",
  };
}

function readBullets(value: unknown): string[] {
  if (!Array.isArray(value)) return [];
  return value.filter((item): item is string => typeof item === "string" && item.trim().length > 0);
}

function iso(value: Date | null): string | null {
  if (!(value instanceof Date) || Number.isNaN(value.getTime())) return null;
  return value.toISOString();
}

/** The target level for a skill: the chosen career's direction list, else the older O*NET list, else 5. */
export function skillTargetLevel(goalNodeId: string | null, occupationId: string | null, skillId: string): number {
  const direction = directionSkillLinks(goalNodeId).find((item) => item.skillId === skillId);
  if (direction) return direction.targetLevel;
  if (!occupationId) return 5;
  const link = OCCUPATION_SKILLS[occupationId]?.find((item) => item.skillId === skillId);
  return link?.targetLevel ?? 5;
}

function skillNames(ids: readonly string[]): string[] {
  return ids.map((skillId) => skillRecord(skillId)?.name ?? skillId);
}

function targetIds(value: unknown): string[] {
  if (!Array.isArray(value)) return [];
  return value.filter((item): item is string => typeof item === "string" && item.length > 0);
}

async function readPlans(userId: string): Promise<FinishRow[]> {
  return db
    .select({
      id: actionPlans.id,
      status: actionPlans.status,
      kind: actionPlans.kind,
      goalNodeId: actionPlans.goalNodeId,
      goalLevel: actionPlans.goalLevel,
      goalTitle: actionPlans.goalTitle,
      goalSource: actionPlans.goalSource,
      occupationId: actionPlans.occupationId,
      targetSkillIds: actionPlans.targetSkillIds,
      hoursPerWeek: actionPlans.hoursPerWeek,
      totalWeeks: actionPlans.totalWeeks,
      budgetUsd: actionPlans.budgetUsd,
      summary: actionPlans.summary,
      why: actionPlans.why,
      deliverable: actionPlans.deliverable,
      completion: actionPlans.completion,
      proofUrl: actionPlans.proofUrl,
      resumeBullets: actionPlans.resumeBullets,
      completedAt: actionPlans.completedAt,
      feedbackDismissedAt: actionPlans.feedbackDismissedAt,
    })
    .from(actionPlans)
    .where(eq(actionPlans.userId, userId));
}

async function feedbackMarks(userId: string): Promise<Set<string>> {
  const rows = await db
    .select({ planId: serviceFeedback.planId })
    .from(serviceFeedback)
    .where(eq(serviceFeedback.userId, userId));
  return new Set(rows.flatMap((row) => (row.planId ? [row.planId] : [])));
}

function toState(plans: readonly FinishRow[], savedFeedback: ReadonlySet<string>): ProjectFinishState {
  const activeRow = plans.find((plan) => plan.status === "active" && plan.kind === "skill_project") ?? null;
  const past: PastProject[] = plans
    .filter((plan) => plan.id !== activeRow?.id && plan.status === "archived" && plan.completedAt)
    .map((plan) => ({
      planId: plan.id,
      title: plan.goalTitle,
      completedAt: iso(plan.completedAt),
      bullets: readBullets(plan.resumeBullets),
    }))
    .sort((left, right) => (right.completedAt ?? "").localeCompare(left.completedAt ?? ""));
  if (!activeRow) return { active: null, past };
  const answers = readAnswers(activeRow.completion, activeRow.proofUrl);
  const active: ActiveFinish = {
    planId: activeRow.id,
    title: activeRow.goalTitle,
    completed: activeRow.completedAt != null,
    built: answers.built,
    measured: answers.measured,
    hardest: answers.hardest,
    link: answers.link,
    bullets: readBullets(activeRow.resumeBullets),
    feedback: savedFeedback.has(activeRow.id) ? "saved" : activeRow.feedbackDismissedAt ? "skipped" : "open",
  };
  return { active, past };
}

/** Null when a 0016 completion column or the service_feedback table is missing. */
export async function loadProjectFinish(userId: string): Promise<LoadedFinish> {
  if (!userId) return { available: false };
  try {
    const [plans, saved] = await Promise.all([readPlans(userId), feedbackMarks(userId)]);
    return { available: true, state: toState(plans, saved) };
  } catch (error) {
    if (finishHidden(error)) return { available: false };
    throw error;
  }
}

async function ownPlan(userId: string, planId: string): Promise<FinishRow> {
  try {
    const plans = await readPlans(userId);
    const plan = plans.find((item) => item.id === planId);
    if (!plan || plan.kind !== "skill_project") throw new ApiError(404, "not_found", "Plan not found.");
    return plan;
  } catch (error) {
    if (error instanceof ApiError) throw error;
    unavailable(error);
  }
}

async function ensureCatalog(skillIds: readonly string[]): Promise<void> {
  if (skillIds.length === 0) return;
  const existing = await db.select({ id: actionSkills.id }).from(actionSkills);
  const have = new Set(existing.map((row) => row.id));
  const now = new Date();
  for (const skillId of skillIds) {
    if (have.has(skillId)) continue;
    const record = skillRecord(skillId);
    if (!record) continue;
    try {
      await db.insert(actionSkills).values({
        id: skillId,
        name: record.name,
        family: record.family,
        description: record.description,
        source: record.source,
        onetElementId: record.onetElementId,
        active: true,
        createdAt: now,
        updatedAt: now,
      });
    } catch (error) {
      if (!isUniqueViolation(error)) throw error;
    }
    have.add(skillId);
  }
}

async function raiseTargets(userId: string, plan: FinishRow, now: Date): Promise<unknown[]> {
  const ids = targetIds(plan.targetSkillIds);
  if (ids.length === 0) return [];
  const saved = await db
    .select({ skillId: studentSkills.skillId, rating: studentSkills.rating })
    .from(studentSkills)
    .where(eq(studentSkills.userId, userId));
  const current = new Map(saved.map((row) => [row.skillId, ratingValue(row.rating)]));
  await ensureCatalog(ids);
  return ids.map((skillId) => {
    const rating = raisedSkillRating(current.get(skillId) ?? null, skillTargetLevel(plan.goalNodeId, plan.occupationId, skillId));
    if (current.has(skillId)) {
      return db
        .update(studentSkills)
        .set({ rating, source: "project", updatedAt: now })
        .where(and(eq(studentSkills.userId, userId), eq(studentSkills.skillId, skillId)));
    }
    return db.insert(studentSkills).values({
      userId,
      skillId,
      rating,
      source: "project",
      updatedAt: now,
    });
  });
}

export async function finishProject(userId: string, input: FinishInput): Promise<ProjectFinishState> {
  if (!userId) throw new Error("missing_user_id");
  const plan = await ownPlan(userId, input.planId);
  if (plan.status !== "active") throw new ApiError(409, "plan_archived", "That project is already closed.");
  if (plan.completedAt) throw new ApiError(409, "already_finished", "This project is already finished.");
  const now = new Date();
  try {
    const ratingWrites = await raiseTargets(userId, plan, now);
    const completionWrite = db
      .update(actionPlans)
      .set({
        completion: { built: input.built, measured: input.measured, hardest: input.hardest },
        proofUrl: input.link || null,
        completedAt: now,
        updatedAt: now,
      })
      .where(and(eq(actionPlans.userId, userId), eq(actionPlans.id, plan.id), eq(actionPlans.status, "active")));
    await db.batch([completionWrite, ...ratingWrites] as unknown as Parameters<typeof db.batch>[0]);
  } catch (error) {
    if (error instanceof ApiError) throw error;
    unavailable(error);
  }
  const loaded = await loadProjectFinish(userId);
  if (!loaded.available) throw new ApiError(503, "action_unavailable", "Finishing a project is not available on this database yet.");
  return loaded.state;
}

async function requireCompleted(userId: string, planId: string): Promise<FinishRow> {
  const plan = await ownPlan(userId, planId);
  if (!plan.completedAt) throw new ApiError(400, "not_finished", "Finish the project before writing bullets.");
  const answers = readAnswers(plan.completion, plan.proofUrl);
  if (!answers.built.trim() || !answers.hardest.trim()) {
    throw new ApiError(400, "not_finished", "Finish the project before writing bullets.");
  }
  return plan;
}

async function saveBullets(userId: string, planId: string, bullets: readonly string[]): Promise<void> {
  await db
    .update(actionPlans)
    .set({ resumeBullets: [...bullets], updatedAt: new Date() })
    .where(and(eq(actionPlans.userId, userId), eq(actionPlans.id, planId)));
}

export async function generateResumeBullets(userId: string, planId: string): Promise<{ state: ProjectFinishState; capMessage: string | null }> {
  if (!userId) throw new Error("missing_user_id");
  const plan = await requireCompleted(userId, planId);
  const answers = readAnswers(plan.completion, plan.proofUrl);
  const ids = targetIds(plan.targetSkillIds);
  try {
    const bullets = await writeResumeBullets({
      userId,
      planId: plan.id,
      title: plan.goalTitle,
      summary: plan.summary ?? "",
      why: plan.why ?? "",
      deliverable: plan.deliverable ?? "",
      skills: skillNames(ids),
      hoursPerWeek: wholeNumber(plan.hoursPerWeek),
      totalWeeks: wholeNumber(plan.totalWeeks),
      built: answers.built,
      measured: answers.measured,
      hardest: answers.hardest,
      link: answers.link,
      answers,
    });
    const clean = stripBulletNumbers(bullets, answersText(answers));
    await saveBullets(userId, plan.id, clean);
  } catch (error) {
    if (error instanceof AiCapError) {
      const loaded = await loadProjectFinish(userId);
      if (!loaded.available) throw new ApiError(503, "action_unavailable", "Finishing a project is not available on this database yet.");
      return { state: loaded.state, capMessage: RESUME_CAP_MESSAGE };
    }
    if (error instanceof ApiError) throw error;
    unavailable(error);
  }
  const loaded = await loadProjectFinish(userId);
  if (!loaded.available) throw new ApiError(503, "action_unavailable", "Finishing a project is not available on this database yet.");
  return { state: loaded.state, capMessage: null };
}

export async function updateResumeBullets(userId: string, input: SaveBulletsInput): Promise<ProjectFinishState> {
  if (!userId) throw new Error("missing_user_id");
  const plan = await requireCompleted(userId, input.planId);
  try {
    await saveBullets(userId, plan.id, input.bullets);
  } catch (error) {
    if (error instanceof ApiError) throw error;
    unavailable(error);
  }
  const loaded = await loadProjectFinish(userId);
  if (!loaded.available) throw new ApiError(503, "action_unavailable", "Finishing a project is not available on this database yet.");
  return loaded.state;
}

export async function saveServiceFeedback(userId: string, input: ServiceFeedbackInput): Promise<ProjectFinishState> {
  if (!userId) throw new Error("missing_user_id");
  const plan = await requireCompleted(userId, input.planId);
  const now = new Date();
  try {
    const [existing] = await db
      .select({ id: serviceFeedback.id })
      .from(serviceFeedback)
      .where(and(eq(serviceFeedback.userId, userId), eq(serviceFeedback.planId, plan.id)))
      .limit(1);
    const worked = input.worked || null;
    const change = input.change || null;
    const saved = {
      rating: input.rating,
      worked,
      change,
      okToContact: input.okToContact,
      context: "project_complete" as const,
    };
    if (existing) {
      await db
        .update(serviceFeedback)
        .set(saved)
        .where(and(eq(serviceFeedback.userId, userId), eq(serviceFeedback.id, existing.id)));
    } else {
      try {
        await db.insert(serviceFeedback).values({
          id: crypto.randomUUID(),
          userId,
          planId: plan.id,
          ...saved,
          createdAt: now,
        });
      } catch (error) {
        // Two saves can pass the select together. The plan unique index keeps one row.
        if (!isUniqueViolation(error)) throw error;
        await db
          .update(serviceFeedback)
          .set(saved)
          .where(and(eq(serviceFeedback.userId, userId), eq(serviceFeedback.planId, plan.id)));
      }
    }
  } catch (error) {
    if (error instanceof ApiError) throw error;
    unavailable(error);
  }
  const loaded = await loadProjectFinish(userId);
  if (!loaded.available) throw new ApiError(503, "action_unavailable", "Finishing a project is not available on this database yet.");
  return loaded.state;
}

export async function skipServiceFeedback(userId: string, planId: string): Promise<ProjectFinishState> {
  if (!userId) throw new Error("missing_user_id");
  const plan = await requireCompleted(userId, planId);
  try {
    await db
      .update(actionPlans)
      .set({ feedbackDismissedAt: new Date(), updatedAt: new Date() })
      .where(and(eq(actionPlans.userId, userId), eq(actionPlans.id, plan.id)));
  } catch (error) {
    if (error instanceof ApiError) throw error;
    unavailable(error);
  }
  const loaded = await loadProjectFinish(userId);
  if (!loaded.available) throw new ApiError(503, "action_unavailable", "Finishing a project is not available on this database yet.");
  return loaded.state;
}

export async function startNextProject(userId: string, planId: string): Promise<{ nextHref: string }> {
  if (!userId) throw new Error("missing_user_id");
  const plan = await requireCompleted(userId, planId);
  const now = new Date();
  const chosen = await loadChosenDirection(userId);
  const goalNodeId = chosen?.nodeId ?? plan.goalNodeId;
  const goalLevel = chosen?.level ?? (plan.goalLevel === "specialization" ? "specialization" : "occupation");
  const goalTitle = chosen?.title ?? plan.goalTitle;
  const goalSource = chosen ? "atlas_pursuing" : plan.goalSource === "manual" ? "manual" : "atlas_pursuing";
  const occupationId = occupationIdForDirection(goalNodeId) ?? plan.occupationId;
  const hoursPerWeek = wholeNumber(plan.hoursPerWeek);
  const totalWeeks = wholeNumber(plan.totalWeeks);
  const budgetUsd = wholeNumber(plan.budgetUsd);
  try {
    if (plan.status === "active") {
      await db
        .update(actionPlans)
        .set({ status: "archived", updatedAt: now })
        .where(and(eq(actionPlans.userId, userId), eq(actionPlans.id, plan.id), eq(actionPlans.status, "active")));
    }
    const drafts = await db
      .select({ id: actionPlans.id })
      .from(actionPlans)
      .where(and(eq(actionPlans.userId, userId), eq(actionPlans.status, "draft")))
      .limit(1);
    const draftValues = {
      goalNodeId,
      goalLevel,
      goalTitle,
      goalSource,
      kind: "skill_project",
      occupationId,
      hoursPerWeek,
      totalWeeks,
      budgetUsd,
      updatedAt: now,
    };
    const draft = drafts[0];
    if (draft) {
      await db
        .update(actionPlans)
        .set(draftValues)
        .where(and(eq(actionPlans.userId, userId), eq(actionPlans.id, draft.id), eq(actionPlans.status, "draft")));
    } else {
      await db.insert(actionPlans).values({
        id: crypto.randomUUID(),
        userId,
        ...draftValues,
        draftSource: "template_v1",
        status: "draft",
        createdAt: now,
      });
    }
  } catch (error) {
    if (error instanceof ApiError) throw error;
    unavailable(error);
  }
  return { nextHref: NEXT_PROJECT_HREF };
}
