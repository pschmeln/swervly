/**
 * Generate and accept a project for the signed-in student's own draft.
 * The user id comes from the session. A plan id in the body must be that loaded row.
 */
import { and, desc, eq, ne } from "drizzle-orm";
import { db } from "@/db";
import { actionPlans, actionTasks, assessments, studentSkills, type ActionPlan } from "@/db/schema";
import { OCCUPATION_SKILLS, SKILLS } from "@/content/occupation-skills";
import { isMissingActionRelation, isMissingOptionalActionTable } from "@/features/action/db-errors";
import { generateProject, type ProjectBrief } from "@/features/action/generate";
import { ALL_TARGETS_MET_MESSAGE, topGaps } from "@/features/action/gaps";
import { checkProject, projectSchema, type GeneratedProject, type ProjectLimits } from "@/features/action/project-output";
import { PROMPT_VERSION } from "@/features/action/prompts/project";
import { isMissingSetupColumn } from "@/features/action/setup-server";
import { occupationIdForDirection } from "@/features/action/setup";
import { ratingValue, skillsComplete, wholeNumber, type SkillRatingValue } from "@/features/action/setup-rules";
import { styleProfile } from "@/features/action/style";
import { ApiError } from "@/lib/api";
import { isUndefinedTable, isUniqueViolation } from "@/lib/db-errors";
import { scoresFromStored, type TraitScores } from "@/features/profile/scoring";

export type AcceptedTask = {
  id: string;
  title: string;
  status: "todo";
  weekNumber: number;
};

function setupDown(error: unknown): boolean {
  return (
    isMissingSetupColumn(error) ||
    isUndefinedTable(error) ||
    isMissingActionRelation(error) ||
    isMissingOptionalActionTable(error)
  );
}

function unavailable(error: unknown): never {
  if (setupDown(error)) {
    throw new ApiError(503, "action_unavailable", "My plan setup is not available on this database yet.");
  }
  throw error;
}

/** The caller's draft, loaded with the user id in the query. Never the body's plan id. */
async function loadOwnDraft(userId: string): Promise<ActionPlan | null> {
  try {
    const [draft] = await db
      .select()
      .from(actionPlans)
      .where(and(eq(actionPlans.userId, userId), eq(actionPlans.status, "draft")))
      .limit(1);
    return draft ?? null;
  } catch (error) {
    unavailable(error);
  }
}

function requireOwnDraft(plan: ActionPlan | null, planId: string): ActionPlan {
  if (!plan || plan.id !== planId) throw new ApiError(404, "not_found", "Plan not found.");
  return plan;
}

async function readRatings(userId: string): Promise<Map<string, SkillRatingValue | null>> {
  try {
    const rows = await db
      .select({ skillId: studentSkills.skillId, rating: studentSkills.rating })
      .from(studentSkills)
      .where(eq(studentSkills.userId, userId));
    return new Map(rows.map((row) => [row.skillId, ratingValue(row.rating)]));
  } catch (error) {
    unavailable(error);
  }
}

async function loadScores(userId: string): Promise<TraitScores | null> {
  try {
    const [row] = await db
      .select({ scored: assessments.scored })
      .from(assessments)
      .where(eq(assessments.userId, userId))
      .orderBy(desc(assessments.takenAt))
      .limit(1);
    return scoresFromStored(row?.scored);
  } catch (error) {
    if (isUndefinedTable(error)) return null;
    throw error;
  }
}

function limitsFor(brief: ProjectBrief): ProjectLimits {
  return {
    hoursPerWeek: brief.hoursPerWeek,
    totalWeeks: brief.totalWeeks,
    budgetUsd: brief.budgetUsd,
    allowedSkillIds: brief.gaps.map((skill) => skill.skillId),
  };
}

function occupationOf(plan: ActionPlan): string | null {
  if (plan.occupationId && OCCUPATION_SKILLS[plan.occupationId]) return plan.occupationId;
  const derived = occupationIdForDirection(plan.goalNodeId);
  return derived && OCCUPATION_SKILLS[derived] ? derived : null;
}

async function briefFor(user: { id: string; year: number | null }, plan: ActionPlan): Promise<ProjectBrief> {
  const hoursPerWeek = wholeNumber(plan.hoursPerWeek);
  const totalWeeks = wholeNumber(plan.totalWeeks);
  const budgetUsd = wholeNumber(plan.budgetUsd);
  if (hoursPerWeek == null || totalWeeks == null || budgetUsd == null) {
    throw new ApiError(400, "setup_incomplete", "Save a timeframe before you generate a project.");
  }
  const occupationId = occupationOf(plan);
  if (!occupationId) throw new ApiError(400, "no_direction", "Pick a direction first.");
  const links = OCCUPATION_SKILLS[occupationId] ?? [];
  const defined = links.flatMap((link) => {
    const skill = SKILLS[link.skillId];
    if (!skill) return [];
    return [{ ...link, name: skill.name, family: skill.family }];
  });
  if (defined.length === 0) throw new ApiError(400, "no_skills", "This direction has no skill list yet.");

  const saved = await readRatings(user.id);
  const ratings: Record<string, SkillRatingValue | null> = {};
  for (const skill of defined) ratings[skill.skillId] = saved.get(skill.skillId) ?? null;
  if (!skillsComplete(defined.map((skill) => ({ rating: ratings[skill.skillId] ?? null })))) {
    throw new ApiError(400, "skills_unrated", "Rate every skill before you generate a project.");
  }
  const gaps = topGaps(defined, ratings);
  if (gaps.length === 0) throw new ApiError(400, "targets_met", ALL_TARGETS_MET_MESSAGE);

  const byId = new Map(defined.map((skill) => [skill.skillId, skill]));
  const ratingRecord: Record<string, number> = {};
  for (const [skillId, rating] of saved) {
    if (rating) ratingRecord[skillId] = rating;
  }
  const profile = styleProfile(await loadScores(user.id), ratingRecord);
  return {
    userId: user.id,
    planId: plan.id,
    directionTitle: plan.goalTitle,
    year: user.year,
    hoursPerWeek,
    totalWeeks,
    budgetUsd,
    gaps: gaps.flatMap((gap) => {
      const skill = byId.get(gap.skillId);
      if (!skill) return [];
      return [{
        skillId: gap.skillId,
        name: skill.name,
        family: skill.family,
        rating: gap.rating,
        targetLevel: gap.targetLevel,
        importance: gap.importance,
        gap: gap.gap,
      }];
    }),
    profile,
    strongSkills: profile.strongSkillIds.flatMap((skillId) => {
      const skill = SKILLS[skillId];
      return [{ skillId, name: skill?.name ?? skillId }];
    }),
  };
}

export async function generateOwnedProject(
  user: { id: string; year: number | null },
  planId: string,
): Promise<GeneratedProject> {
  if (!user.id) throw new Error("missing_user_id");
  const plan = requireOwnDraft(await loadOwnDraft(user.id), planId);
  return generateProject(await briefFor(user, plan));
}

export async function acceptOwnedProject(
  user: { id: string; year: number | null },
  planId: string,
  rawProject: unknown,
): Promise<{ planId: string; title: string; tasks: AcceptedTask[] }> {
  if (!user.id) throw new Error("missing_user_id");
  const plan = requireOwnDraft(await loadOwnDraft(user.id), planId);
  const brief = await briefFor(user, plan);
  const limits = limitsFor(brief);
  const parsed = projectSchema(limits).safeParse(rawProject);
  if (!parsed.success || checkProject(parsed.data, limits).length > 0) {
    throw new ApiError(400, "project_rejected", "That project doesn't fit this timeframe or budget.");
  }
  const project = parsed.data;
  const now = new Date();
  const tasks: AcceptedTask[] = [];
  const rows = project.weeks.flatMap((week, weekIndex) =>
    week.tasks.map((task, taskIndex) => {
      const id = crypto.randomUUID();
      const weekNumber = weekIndex + 1;
      tasks.push({ id, title: task.title, status: "todo", weekNumber });
      return {
        id,
        planId: plan.id,
        userId: user.id,
        title: task.title,
        description: null,
        phase: "practice" as const,
        status: "todo" as const,
        sortOrder: weekIndex * 5 + taskIndex,
        origin: "ai",
        originKey: `gen-w${weekNumber}-t${taskIndex}`,
        explanation: week.goal,
        dueOn: null,
        completedAt: null,
        createdAt: now,
        updatedAt: now,
        weekNumber,
        estHours: task.hours.toFixed(1),
        kind: "core" as const,
        addedInAdjustment: false,
      };
    }),
  );

  // Never this plan: a second, overlapping accept must not archive the project the first one activated.
  const archive = db
    .update(actionPlans)
    .set({ status: "archived", updatedAt: now })
    .where(and(eq(actionPlans.userId, user.id), eq(actionPlans.status, "active"), ne(actionPlans.id, plan.id)));
  const activate = db
    .update(actionPlans)
    .set({
      status: "active",
      draftSource: "ai_project_v1",
      goalTitle: project.title,
      weeklyHours: brief.hoursPerWeek,
      horizonWeeks: brief.totalWeeks,
      targetSkillIds: project.target_skill_ids.map((item) => item.skill_id),
      styleProfile: brief.profile,
      summary: project.summary,
      why: project.why,
      deliverable: project.deliverable,
      materials: project.materials,
      safetyNote: project.safety_note,
      promptVersion: PROMPT_VERSION,
      startedAt: now,
      updatedAt: now,
    })
    .where(and(eq(actionPlans.userId, user.id), eq(actionPlans.id, plan.id), eq(actionPlans.status, "draft")));
  try {
    await db.batch([archive, activate, ...rows.map((row) => db.insert(actionTasks).values(row))] as never);
  } catch (error) {
    // Two overlapping accepts both loaded the draft: the second one's task keys collide and its whole
    // batch rolls back, so the first accept stands.
    if (isUniqueViolation(error, "action_tasks_plan_origin_key_uq")) {
      throw new ApiError(409, "already_accepted", "This project is already saved. Refresh the page to see it.");
    }
    unavailable(error);
  }
  return { planId: plan.id, title: project.title, tasks };
}
