/**
 * Action read layer (contract 1b). The advisor lane reads Action data only through these
 * functions, never from the Action tables directly. Never selects service feedback (L9).
 *
 * To change a signature, the owner opens a small PR that changes only this file, and the other
 * founder approves it.
 *
 * onTrack: tasks already done is at least the number of tasks planned for the weeks so far
 * (week_number at or before the current week). Tasks with no week do not count as planned.
 * styleTags come from the plan's saved style_profile, using the same tags as the style module.
 */

import { and, asc, desc, eq, inArray } from "drizzle-orm";
import { db } from "@/db";
import {
  actionPlans,
  actionSkills,
  actionTasks,
  careerAtlasMarks,
  occupationSkills,
  projectChatMessages,
  projectCheckins,
  studentSkills,
} from "@/db/schema";
import { gapFor } from "@/features/action/gaps";
import { STYLE_PROFILE_VERSION, styleTags as styleTagsFromProfile, type StyleSettings } from "@/features/action/style";

export type SkillRating = {
  skillId: string;
  name: string;
  family: string;
  /** null = not rated yet */
  rating: 1 | 2 | 3 | 4 | 5 | null;
  targetLevel: number;
  importance: number;
  /** importance × max(0, target − rating). Unrated skills contribute 0. */
  gap: number;
  source: "self" | "project" | null;
};

export type StudentSkills = { occupationId: string | null; skills: SkillRating[] };

export type ProjectSummary = {
  planId: string;
  title: string;
  status: "draft" | "active" | "done";
  occupationId: string | null;
  targetSkills: { skillId: string; name: string }[];
  /** From the D11 style profile. */
  styleTags: string[];
  hoursPerWeek: number | null;
  totalWeeks: number | null;
  budgetUsd: number | null;
  currentWeek: number | null;
  tasksDone: number;
  tasksTotal: number;
  onTrack: boolean;
  lastDifficulty: "too_easy" | "about_right" | "too_hard" | null;
  /** Accepted schedule changes. */
  adjustments: number;
  startedAt: string | null;
  completedAt: string | null;
  resumeBullets: string[] | null;
};

export type ProjectChatMessage = { role: "user" | "assistant"; content: string; createdAt: string };

export type SkillGapCount = {
  occupationId: string;
  skillId: string;
  name: string;
  studentsWithGap: number;
  avgGap: number;
};

const OCCUPATION_ID = /^occ:onet:[0-9]{2}-[0-9]{4}\.[0-9]{2}$/;
const WEEK_MS = 7 * 24 * 60 * 60 * 1000;

const SETTING_VALUES = {
  spec: ["clear_spec", "neutral", "open_ended"],
  plan: ["short_sprints", "neutral", "detailed_plan"],
  share: ["solo_writeup", "neutral", "demo_presentation"],
  framing: ["benchmark", "neutral", "helping_people"],
  pacing: ["bigger_chunks", "neutral", "more_checkpoints"],
} as const;

type Scale = 1 | 2 | 3 | 4 | 5;
type Difficulty = "too_easy" | "about_right" | "too_hard";

function cleanIds(userIds: readonly string[]): string[] {
  return [...new Set(userIds.filter((id) => typeof id === "string" && id.length > 0))];
}

function isOccupationId(value: string | null | undefined): value is string {
  return typeof value === "string" && OCCUPATION_ID.test(value);
}

function scale(value: unknown): Scale | null {
  const number = typeof value === "number" ? value : typeof value === "string" && value.trim() !== "" ? Number(value) : Number.NaN;
  if (number === 1 || number === 2 || number === 3 || number === 4 || number === 5) return number;
  return null;
}

function asDate(value: unknown): Date | null {
  if (value instanceof Date && !Number.isNaN(value.getTime())) return value;
  if (typeof value === "string" && value.trim() !== "") {
    const date = new Date(value);
    return Number.isNaN(date.getTime()) ? null : date;
  }
  return null;
}

function iso(value: unknown): string | null {
  const date = asDate(value);
  return date ? date.toISOString() : null;
}

function asNumber(value: unknown): number | null {
  if (typeof value === "number" && Number.isFinite(value)) return value;
  if (typeof value === "string" && value.trim() !== "" && Number.isFinite(Number(value))) return Number(value);
  return null;
}

function stringList(value: unknown): string[] {
  if (!Array.isArray(value)) return [];
  return value.filter((item): item is string => typeof item === "string" && item.length > 0);
}

function resumeBullets(value: unknown): string[] | null {
  const list = Array.isArray(value) ? value : null;
  if (!list || list.some((item) => typeof item !== "string")) return null;
  return list;
}

function isSetting<Key extends keyof typeof SETTING_VALUES>(
  key: Key,
  value: unknown,
): value is (typeof SETTING_VALUES)[Key][number] {
  return typeof value === "string" && (SETTING_VALUES[key] as readonly string[]).includes(value);
}

function tagsFromSaved(value: unknown): string[] {
  const record = value && typeof value === "object" && !Array.isArray(value) ? value as { settings?: unknown } : null;
  const settings = record?.settings;
  if (!settings || typeof settings !== "object" || Array.isArray(settings)) return [];
  const saved = settings as Record<string, unknown>;
  if (
    !isSetting("spec", saved.spec) ||
    !isSetting("plan", saved.plan) ||
    !isSetting("share", saved.share) ||
    !isSetting("framing", saved.framing) ||
    !isSetting("pacing", saved.pacing)
  ) {
    return [];
  }
  const parsed: StyleSettings = {
    spec: saved.spec,
    plan: saved.plan,
    share: saved.share,
    framing: saved.framing,
    pacing: saved.pacing,
  };
  return styleTagsFromProfile({
    version: STYLE_PROFILE_VERSION,
    bands: null,
    settings: parsed,
    strongSkillIds: [],
    archetype: null,
  });
}

/** Week 1 starts at startedAt. Null when the project has not started or has no week count. */
function currentWeek(startedAt: Date | null, totalWeeks: number | null, now: Date): number | null {
  if (!startedAt || totalWeeks == null || !Number.isInteger(totalWeeks) || totalWeeks < 1) return null;
  const elapsed = now.getTime() - startedAt.getTime();
  if (elapsed < 0) return null;
  return Math.min(totalWeeks, Math.floor(elapsed / WEEK_MS) + 1);
}

function onTrack(tasks: readonly { status: string; weekNumber: number | null }[], week: number | null): boolean {
  const planned = tasks.filter((task) => task.weekNumber != null && task.weekNumber <= (week ?? 0)).length;
  const done = tasks.filter((task) => task.status === "done").length;
  return done >= planned;
}

/**
 * The database stores draft, active, and archived. This summary's "done" is a finished or
 * closed plan: completed_at is set, or the plan was archived.
 */
function summaryStatus(status: string, completedAt: Date | null): ProjectSummary["status"] {
  if (completedAt || status === "archived") return "done";
  if (status === "draft") return "draft";
  return "active";
}

function ratingSource(value: unknown): SkillRating["source"] {
  if (value === "self" || value === "project") return value;
  return null;
}

function difficulty(value: unknown): Difficulty | null {
  if (value === "too_easy" || value === "about_right" || value === "too_hard") return value;
  return null;
}

function gapValue(importance: unknown, targetLevel: unknown, rating: Scale | null): number {
  if (rating == null) return 0;
  const importanceScale = scale(importance);
  const targetScale = scale(targetLevel);
  if (importanceScale == null || targetScale == null) return 0;
  return gapFor(importanceScale, targetScale, rating);
}

type OccupationSkillRow = {
  occupationId: string;
  skillId: string;
  name: string;
  family: string;
  importance: number;
  targetLevel: number;
};

async function occupationForUsers(userIds: readonly string[]): Promise<Map<string, string>> {
  const found = new Map<string, string>();
  if (userIds.length === 0) return found;
  const marks = await db
    .select({ userId: careerAtlasMarks.userId, nodeId: careerAtlasMarks.nodeId })
    .from(careerAtlasMarks)
    .where(and(inArray(careerAtlasMarks.userId, [...userIds]), eq(careerAtlasMarks.mark, "pursuing")));
  for (const mark of marks) {
    if (isOccupationId(mark.nodeId)) found.set(mark.userId, mark.nodeId);
  }
  const missing = userIds.filter((id) => !found.has(id));
  if (missing.length === 0) return found;
  const plans = await db
    .select({
      userId: actionPlans.userId,
      occupationId: actionPlans.occupationId,
    })
    .from(actionPlans)
    .where(inArray(actionPlans.userId, missing))
    .orderBy(desc(actionPlans.updatedAt));
  for (const plan of plans) {
    if (found.has(plan.userId) || !isOccupationId(plan.occupationId)) continue;
    found.set(plan.userId, plan.occupationId);
  }
  return found;
}

async function occupationSkillRows(occupationIds: readonly string[]): Promise<OccupationSkillRow[]> {
  if (occupationIds.length === 0) return [];
  const links = await db
    .select({
      occupationId: occupationSkills.occupationId,
      skillId: occupationSkills.skillId,
      importance: occupationSkills.importance,
      targetLevel: occupationSkills.targetLevel,
    })
    .from(occupationSkills)
    .where(inArray(occupationSkills.occupationId, [...occupationIds]));
  const skillIds = [...new Set(links.map((link) => link.skillId))];
  if (skillIds.length === 0) return [];
  const catalog = await db
    .select({ id: actionSkills.id, name: actionSkills.name, family: actionSkills.family })
    .from(actionSkills)
    .where(inArray(actionSkills.id, skillIds));
  const byId = new Map(catalog.map((row) => [row.id, row]));
  return links.flatMap((link) => {
    const skill = byId.get(link.skillId);
    const importance = scale(link.importance);
    const targetLevel = scale(link.targetLevel);
    if (!skill || importance == null || targetLevel == null) return [];
    return [{
      occupationId: link.occupationId,
      skillId: link.skillId,
      name: skill.name,
      family: skill.family,
      importance,
      targetLevel,
    }];
  });
}

function compareSkills(left: SkillRating, right: SkillRating): number {
  if (left.family !== right.family) return left.family < right.family ? -1 : 1;
  if (left.name !== right.name) return left.name < right.name ? -1 : 1;
  if (left.skillId !== right.skillId) return left.skillId < right.skillId ? -1 : 1;
  return 0;
}

export async function getStudentSkills(userId: string): Promise<StudentSkills> {
  if (!userId) return { occupationId: null, skills: [] };
  const occupations = await occupationForUsers([userId]);
  const occupationId = occupations.get(userId) ?? null;
  if (!occupationId) return { occupationId: null, skills: [] };
  const [defined, ratings] = await Promise.all([
    occupationSkillRows([occupationId]),
    db
      .select({
        skillId: studentSkills.skillId,
        rating: studentSkills.rating,
        source: studentSkills.source,
      })
      .from(studentSkills)
      .where(eq(studentSkills.userId, userId)),
  ]);
  const bySkill = new Map(ratings.map((row) => [row.skillId, row]));
  const skills = defined
    .filter((row) => row.occupationId === occupationId)
    .map((row): SkillRating => {
      const saved = bySkill.get(row.skillId);
      const rating = saved ? scale(saved.rating) : null;
      return {
        skillId: row.skillId,
        name: row.name,
        family: row.family,
        rating,
        targetLevel: row.targetLevel,
        importance: row.importance,
        gap: gapValue(row.importance, row.targetLevel, rating),
        source: rating ? ratingSource(saved?.source) : null,
      };
    })
    .sort(compareSkills);
  return { occupationId, skills };
}

export async function getProjectsForUsers(userIds: string[]): Promise<ProjectSummary[]> {
  const ids = cleanIds(userIds);
  if (ids.length === 0) return [];
  const plans = await db
    .select()
    .from(actionPlans)
    .where(and(inArray(actionPlans.userId, ids), eq(actionPlans.kind, "skill_project")))
    .orderBy(asc(actionPlans.createdAt), asc(actionPlans.id));
  if (plans.length === 0) return [];
  const planIds = plans.map((plan) => plan.id);
  const [tasks, checkins] = await Promise.all([
    db
      .select({
        planId: actionTasks.planId,
        userId: actionTasks.userId,
        status: actionTasks.status,
        weekNumber: actionTasks.weekNumber,
      })
      .from(actionTasks)
      .where(and(inArray(actionTasks.planId, planIds), inArray(actionTasks.userId, ids))),
    db
      .select({
        planId: projectCheckins.planId,
        userId: projectCheckins.userId,
        weekNumber: projectCheckins.weekNumber,
        difficulty: projectCheckins.difficulty,
        createdAt: projectCheckins.createdAt,
      })
      .from(projectCheckins)
      .where(and(inArray(projectCheckins.planId, planIds), inArray(projectCheckins.userId, ids))),
  ]);
  const targetIds = [...new Set(plans.flatMap((plan) => stringList(plan.targetSkillIds)))];
  const catalog = targetIds.length === 0
    ? []
    : await db
      .select({ id: actionSkills.id, name: actionSkills.name })
      .from(actionSkills)
      .where(inArray(actionSkills.id, targetIds));
  const names = new Map(catalog.map((row) => [row.id, row.name]));
  const now = new Date();
  return plans.map((plan) => {
    const planTasks = tasks.filter((task) => task.planId === plan.id && task.userId === plan.userId);
    const planCheckins = checkins.filter((row) => row.planId === plan.id && row.userId === plan.userId);
    const started = asDate(plan.startedAt);
    const completed = asDate(plan.completedAt);
    const totalWeeks = asNumber(plan.totalWeeks);
    const week = currentWeek(started, totalWeeks, now);
    const latest = [...planCheckins].sort((left, right) => {
      const byWeek = (asNumber(right.weekNumber) ?? 0) - (asNumber(left.weekNumber) ?? 0);
      if (byWeek !== 0) return byWeek;
      return (asDate(right.createdAt)?.getTime() ?? 0) - (asDate(left.createdAt)?.getTime() ?? 0);
    })[0];
    return {
      planId: plan.id,
      title: plan.goalTitle,
      status: summaryStatus(plan.status, completed),
      occupationId: isOccupationId(plan.occupationId) ? plan.occupationId : null,
      targetSkills: stringList(plan.targetSkillIds).map((skillId) => ({ skillId, name: names.get(skillId) ?? "" })),
      styleTags: tagsFromSaved(plan.styleProfile),
      hoursPerWeek: asNumber(plan.hoursPerWeek),
      totalWeeks,
      budgetUsd: asNumber(plan.budgetUsd),
      currentWeek: week,
      tasksDone: planTasks.filter((task) => task.status === "done").length,
      tasksTotal: planTasks.length,
      onTrack: onTrack(
        planTasks.map((task) => ({ status: task.status, weekNumber: asNumber(task.weekNumber) })),
        week,
      ),
      lastDifficulty: difficulty(latest?.difficulty),
      adjustments: asNumber(plan.adjustmentCount) ?? 0,
      startedAt: iso(started),
      completedAt: iso(completed),
      resumeBullets: resumeBullets(plan.resumeBullets),
    };
  });
}

export async function getProjectChat(planId: string): Promise<ProjectChatMessage[]> {
  if (!planId) return [];
  const rows = await db
    .select({
      role: projectChatMessages.role,
      content: projectChatMessages.content,
      createdAt: projectChatMessages.createdAt,
    })
    .from(projectChatMessages)
    .where(eq(projectChatMessages.planId, planId))
    .orderBy(asc(projectChatMessages.createdAt), asc(projectChatMessages.id));
  return rows.flatMap((row) => {
    if (row.role !== "user" && row.role !== "assistant") return [];
    const createdAt = iso(row.createdAt);
    if (!createdAt) return [];
    return [{ role: row.role, content: row.content, createdAt }];
  });
}

export async function getSkillGapCounts(userIds: string[]): Promise<SkillGapCount[]> {
  const ids = cleanIds(userIds);
  if (ids.length === 0) return [];
  const occupations = await occupationForUsers(ids);
  const occupationIds = [...new Set(occupations.values())];
  if (occupationIds.length === 0) return [];
  const [defined, ratings] = await Promise.all([
    occupationSkillRows(occupationIds),
    db
      .select({
        userId: studentSkills.userId,
        skillId: studentSkills.skillId,
        rating: studentSkills.rating,
      })
      .from(studentSkills)
      .where(inArray(studentSkills.userId, ids)),
  ]);
  const ratingKey = (userId: string, skillId: string) => `${userId}\n${skillId}`;
  const ratingByUser = new Map(ratings.map((row) => [ratingKey(row.userId, row.skillId), scale(row.rating)]));
  const grouped = new Map<string, { occupationId: string; skillId: string; name: string; gaps: number[] }>();
  for (const [userId, occupationId] of occupations) {
    for (const skill of defined) {
      if (skill.occupationId !== occupationId) continue;
      const rating = ratingByUser.get(ratingKey(userId, skill.skillId)) ?? null;
      const gap = gapValue(skill.importance, skill.targetLevel, rating);
      if (gap <= 0) continue;
      const key = `${occupationId}\n${skill.skillId}`;
      const bucket = grouped.get(key) ?? { occupationId, skillId: skill.skillId, name: skill.name, gaps: [] };
      bucket.gaps.push(gap);
      grouped.set(key, bucket);
    }
  }
  return [...grouped.values()]
    .map((bucket) => ({
      occupationId: bucket.occupationId,
      skillId: bucket.skillId,
      name: bucket.name,
      studentsWithGap: bucket.gaps.length,
      avgGap: bucket.gaps.reduce((sum, gap) => sum + gap, 0) / bucket.gaps.length,
    }))
    .sort((left, right) => left.occupationId < right.occupationId ? -1 : left.occupationId > right.occupationId ? 1 : left.skillId < right.skillId ? -1 : left.skillId > right.skillId ? 1 : 0);
}
