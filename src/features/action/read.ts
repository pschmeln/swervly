/**
 * Action read layer (contract 1b, owned by Ziang). The advisor lane reads Action data only through
 * these functions, never from the Action tables directly. P1 ships typed stubs that return empty
 * results; Ziang fills in the bodies in Z2. Never returns service feedback (L9).
 *
 * To change a signature, the owner opens a small PR that changes only this file, and the other
 * founder approves it.
 */

export type SkillRating = {
  skillId: string;
  name: string;
  family: string;
  /** null = not rated yet */
  rating: 1 | 2 | 3 | 4 | 5 | null;
  targetLevel: number;
  importance: number;
  /** importance × max(0, target − rating) */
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

export async function getStudentSkills(userId: string): Promise<StudentSkills> {
  void userId;
  return { occupationId: null, skills: [] };
}

export async function getProjectsForUsers(userIds: string[]): Promise<ProjectSummary[]> {
  void userIds;
  return [];
}

export async function getProjectChat(planId: string): Promise<ProjectChatMessage[]> {
  void planId;
  return [];
}

export async function getSkillGapCounts(userIds: string[]): Promise<SkillGapCount[]> {
  void userIds;
  return [];
}
