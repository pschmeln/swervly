import { and, eq } from "drizzle-orm";
import { db } from "@/db";
import { actionPlans, actionSkills, studentSkills, type ActionPlan } from "@/db/schema";
import { isMissingActionRelation, isMissingOptionalActionTable, isUniqueViolation } from "@/features/action/db-errors";
import { loadChosenDirection } from "@/features/direction/chosen";
import { occupationIdForDirection, skillRecord, skillsForOccupation } from "@/features/action/setup";
import {
  ratingValue,
  setupResume,
  skillsComplete,
  unavailableSetup,
  wholeNumber,
  type PlanSetupView,
  type SetupRatingsInput,
  type SetupSkillView,
  type SetupTimeframeInput,
  type SkillRatingValue,
} from "@/features/action/setup-rules";
import { ApiError } from "@/lib/api";
import { isUndefinedTable } from "@/lib/db-errors";
import { errorChain } from "@/lib/failure-chain";

/** Columns migration 0016 adds to action_plans. Older columns must still surface as errors. */
const ACTION_PLAN_0016_COLUMNS = new Set([
  "kind",
  "occupation_id",
  "target_skill_ids",
  "hours_per_week",
  "total_weeks",
  "budget_usd",
  "style_profile",
  "summary",
  "why",
  "deliverable",
  "materials",
  "safety_note",
  "completion",
  "proof_url",
  "resume_bullets",
  "started_at",
  "completed_at",
  "adjustment_count",
  "prompt_version",
  "model",
  "feedback_dismissed_at",
]);

const SETUP_ONLY_TABLE = new Set(["student_skills", "action_skills", "occupation_skills"]);

/**
 * A missing 0016 column (SQLSTATE 42703). This stays off isMissingActionRelation so an
 * account export still throws instead of replacing saved plans with an empty list.
 */
export function isMissingSetupColumn(error: unknown): boolean {
  const chain = errorChain(error);
  const undefinedColumn = chain.some((part) => {
    if (typeof part === "object" && part !== null && (part as { code?: unknown }).code === "42703") return true;
    return part instanceof Error && /\b42703\b/.test(part.message);
  });
  if (!undefinedColumn) return false;
  for (const part of chain) {
    if (!(part instanceof Error)) continue;
    const match = /column\s+"([^"]+)"\s+of\s+relation\s+"([^"]+)"\s+does not exist/i.exec(part.message);
    const column = match?.[1];
    const relation = match?.[2];
    if (!column || !relation) continue;
    if (relation === "action_plans") return ACTION_PLAN_0016_COLUMNS.has(column);
    if (SETUP_ONLY_TABLE.has(relation)) return true;
  }
  return false;
}

function setupUnavailable(error: unknown): boolean {
  return (
    isMissingSetupColumn(error) ||
    isUndefinedTable(error) ||
    isMissingActionRelation(error) ||
    isMissingOptionalActionTable(error)
  );
}

function failUnavailable(error: unknown): never {
  if (setupUnavailable(error)) {
    throw new ApiError(503, "action_unavailable", "My plan setup is not available on this database yet.");
  }
  throw error;
}

function timeframeSaved(plan: ActionPlan | null): boolean {
  if (!plan) return false;
  return wholeNumber(plan.hoursPerWeek) != null && wholeNumber(plan.totalWeeks) != null && wholeNumber(plan.budgetUsd) != null;
}

function applyRatings(
  skills: SetupSkillView[],
  saved: ReadonlyMap<string, SkillRatingValue | null>,
): SetupSkillView[] {
  return skills.map((skill) => ({ ...skill, rating: saved.get(skill.skillId) ?? null }));
}

async function readDraft(userId: string): Promise<ActionPlan | null> {
  const [draft] = await db
    .select()
    .from(actionPlans)
    .where(and(eq(actionPlans.userId, userId), eq(actionPlans.status, "draft")))
    .limit(1);
  return draft ?? null;
}

async function readRatings(userId: string): Promise<Map<string, SkillRatingValue | null>> {
  const rows = await db
    .select({
      skillId: studentSkills.skillId,
      rating: studentSkills.rating,
    })
    .from(studentSkills)
    .where(eq(studentSkills.userId, userId));
  return new Map(rows.map((row) => [row.skillId, ratingValue(row.rating)]));
}

export async function loadPlanSetup(userId: string): Promise<PlanSetupView> {
  if (!userId) return unavailableSetup();
  const chosen = await loadChosenDirection(userId);
  let draft: ActionPlan | null = null;
  let hasActivePlan = false;
  let hasActiveProject = false;
  try {
    const [drafts, active] = await Promise.all([
      db
        .select()
        .from(actionPlans)
        .where(and(eq(actionPlans.userId, userId), eq(actionPlans.status, "draft")))
        .limit(1),
      db
        .select({ id: actionPlans.id, kind: actionPlans.kind })
        .from(actionPlans)
        .where(and(eq(actionPlans.userId, userId), eq(actionPlans.status, "active")))
        .limit(1),
    ]);
    draft = drafts[0] ?? null;
    hasActivePlan = active.length > 0;
    hasActiveProject = active[0]?.kind === "skill_project";
  } catch (error) {
    if (setupUnavailable(error)) return unavailableSetup();
    throw error;
  }

  let saved = new Map<string, SkillRatingValue | null>();
  try {
    saved = await readRatings(userId);
  } catch (error) {
    // A missing skills table can leave ratings empty. A missing 0016 column cannot:
    // the page would otherwise throw and hide the current plan.
    if (isMissingSetupColumn(error)) return unavailableSetup();
    if (!setupUnavailable(error)) throw error;
  }

  const occupationId = chosen ? occupationIdForDirection(chosen.nodeId) : null;
  const skills = applyRatings(skillsForOccupation(occupationId), saved);
  const resume = setupResume({
    hasDirection: chosen != null,
    draftGoalNodeId: draft?.goalNodeId ?? null,
    directionNodeId: chosen?.nodeId ?? null,
    timeframeSaved: timeframeSaved(draft),
    skills,
  });
  return {
    available: true,
    direction: chosen ? { nodeId: chosen.nodeId, title: chosen.title, level: chosen.level } : null,
    draft: draft
      ? {
          id: draft.id,
          goalNodeId: draft.goalNodeId,
          hoursPerWeek: wholeNumber(draft.hoursPerWeek),
          totalWeeks: wholeNumber(draft.totalWeeks),
          budgetUsd: wholeNumber(draft.budgetUsd),
        }
      : null,
    skills,
    resumeStep: resume.step,
    finished: resume.finished,
    hasActivePlan,
    hasActiveProject,
  };
}

/** Confirm the career Direction already saved. The occupation id is never taken from the client. */
export async function saveSetupDirection(userId: string): Promise<PlanSetupView> {
  if (!userId) throw new Error("missing_user_id");
  const chosen = await loadChosenDirection(userId);
  if (!chosen) throw new ApiError(400, "no_direction", "Pick a direction first.");
  const occupationId = occupationIdForDirection(chosen.nodeId);
  const now = new Date();
  try {
    const draft = await readDraft(userId);
    if (draft) {
      await db
        .update(actionPlans)
        .set({
          goalNodeId: chosen.nodeId,
          goalLevel: chosen.level,
          goalTitle: chosen.title,
          goalSource: "atlas_pursuing",
          kind: "skill_project",
          occupationId,
          updatedAt: now,
        })
        .where(and(eq(actionPlans.userId, userId), eq(actionPlans.id, draft.id), eq(actionPlans.status, "draft")));
    } else {
      await db.insert(actionPlans).values({
        id: crypto.randomUUID(),
        userId,
        goalNodeId: chosen.nodeId,
        goalLevel: chosen.level,
        goalTitle: chosen.title,
        goalSource: "atlas_pursuing",
        // The check allows template_v1 until a project is generated.
        draftSource: "template_v1",
        status: "draft",
        kind: "skill_project",
        occupationId,
        createdAt: now,
        updatedAt: now,
      });
    }
  } catch (error) {
    failUnavailable(error);
  }
  return loadPlanSetup(userId);
}

export async function saveSetupTimeframe(userId: string, input: SetupTimeframeInput): Promise<PlanSetupView> {
  if (!userId) throw new Error("missing_user_id");
  const now = new Date();
  try {
    const draft = await readDraft(userId);
    if (!draft) throw new ApiError(400, "no_draft", "Confirm your direction first.");
    await db
      .update(actionPlans)
      .set({
        hoursPerWeek: input.hoursPerWeek,
        totalWeeks: input.totalWeeks,
        budgetUsd: input.budgetUsd,
        updatedAt: now,
      })
      .where(and(eq(actionPlans.userId, userId), eq(actionPlans.id, draft.id), eq(actionPlans.status, "draft")));
  } catch (error) {
    if (error instanceof ApiError) throw error;
    failUnavailable(error);
  }
  return loadPlanSetup(userId);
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
        source: "onet",
        onetElementId: skillId.slice("onet:".length),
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

/** Write self ratings for this user's direction only. finish rejects a missing rating before any write. */
export async function saveSetupRatings(userId: string, input: SetupRatingsInput): Promise<PlanSetupView> {
  if (!userId) throw new Error("missing_user_id");
  const chosen = await loadChosenDirection(userId);
  if (!chosen) throw new ApiError(400, "no_direction", "Pick a direction first.");
  const defined = skillsForOccupation(occupationIdForDirection(chosen.nodeId));
  const allowed = new Set(defined.map((skill) => skill.skillId));
  const incoming = new Map<string, SkillRatingValue>();
  for (const item of input.ratings) {
    if (!allowed.has(item.skillId)) {
      throw new ApiError(400, "unknown_skill", "Rate only the skills for your direction.");
    }
    const rating = ratingValue(item.rating);
    if (!rating) throw new ApiError(400, "invalid_body", "Rate each skill from 1 to 5.");
    incoming.set(item.skillId, rating);
  }

  let saved: Map<string, SkillRatingValue | null>;
  try {
    const draft = await readDraft(userId);
    if (!draft || draft.goalNodeId !== chosen.nodeId) {
      throw new ApiError(400, "no_draft", "Confirm your direction first.");
    }
    saved = await readRatings(userId);
  } catch (error) {
    if (error instanceof ApiError) throw error;
    failUnavailable(error);
  }

  if (input.finish) {
    const merged = defined.map((skill) => incoming.get(skill.skillId) ?? saved.get(skill.skillId) ?? null);
    if (!skillsComplete(merged.map((rating) => ({ rating })))) {
      throw new ApiError(400, "skills_unrated", "Rate every skill before you continue.");
    }
  }

  const now = new Date();
  try {
    await ensureCatalog([...incoming.keys()]);
    for (const [skillId, rating] of incoming) {
      if (saved.has(skillId)) {
        await db
          .update(studentSkills)
          .set({ rating, source: "self", updatedAt: now })
          .where(and(eq(studentSkills.userId, userId), eq(studentSkills.skillId, skillId)));
      } else {
        try {
          await db.insert(studentSkills).values({
            userId,
            skillId,
            rating,
            source: "self",
            updatedAt: now,
          });
        } catch (error) {
          if (!isUniqueViolation(error)) throw error;
          await db
            .update(studentSkills)
            .set({ rating, source: "self", updatedAt: now })
            .where(and(eq(studentSkills.userId, userId), eq(studentSkills.skillId, skillId)));
        }
      }
    }
  } catch (error) {
    if (error instanceof ApiError) throw error;
    failUnavailable(error);
  }
  return loadPlanSetup(userId);
}
