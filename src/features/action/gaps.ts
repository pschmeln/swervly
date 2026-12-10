/**
 * Skill gaps for the Action flow (plan Z4, D4). Pure code, no AI.
 *
 * gap = importance × max(0, target level − rating), with ratings and levels on the 1–5 scale.
 * Skills the student hasn't rated yet are left out: setup requires every skill to be rated
 * before a project is generated, so an unrated or invalid rating never counts as a gap or as met.
 */

export type GapInputSkill = { skillId: string; importance: number; targetLevel: number };
export type SkillRatingValue = 1 | 2 | 3 | 4 | 5;
export type Ratings = Readonly<Record<string, SkillRatingValue | null | undefined>>;

export type RankedGap = GapInputSkill & { rating: SkillRatingValue; gap: number };

/** How many gaps the project generator receives (Z5). */
export const TOP_GAPS = 6;

const isScaleValue = (value: unknown): value is SkillRatingValue =>
  typeof value === "number" && Number.isFinite(value) && Number.isInteger(value) && value >= 1 && value <= 5;

export function gapFor(importance: number, targetLevel: number, rating: number): number {
  if (![importance, targetLevel, rating].every(isScaleValue)) throw new RangeError("Expected integer scale values from 1 to 5");
  return importance * Math.max(0, targetLevel - rating);
}

/** Invalid definitions and all duplicate IDs are errors, even if the student has no rating. */
function validateSkills(skills: readonly GapInputSkill[]) {
  const ids = new Set<string>();
  for (const skill of skills) {
    if (!skill || typeof skill.skillId !== "string" || !skill.skillId.trim() ||
        !isScaleValue(skill.importance) || !isScaleValue(skill.targetLevel)) {
      throw new RangeError("Invalid occupation skill definition");
    }
    if (ids.has(skill.skillId)) throw new Error("Duplicate occupation skill ID");
    ids.add(skill.skillId);
  }
}

/**
 * Every rated skill with its gap, biggest gap first, then higher importance, then skill id,
 * so the same input always gives the same order. Includes skills already at target (gap 0).
 */
export function rankGaps(occupationSkills: readonly GapInputSkill[], ratings: Ratings): RankedGap[] {
  validateSkills(occupationSkills);
  return occupationSkills
    .flatMap((skill): RankedGap[] => {
      // JSONB/objects may contain inherited names; only an own, valid rating counts.
      const rating = ratings && Object.hasOwn(ratings, skill.skillId) ? ratings[skill.skillId] : undefined;
      if (!isScaleValue(rating)) return [];
      return [{ ...skill, rating, gap: gapFor(skill.importance, skill.targetLevel, rating) }];
    })
    .sort(
      (left, right) =>
        right.gap - left.gap || right.importance - left.importance || (left.skillId < right.skillId ? -1 : left.skillId > right.skillId ? 1 : 0),
    );
}

/** The skills the project should target: the top 6 with a real gap. */
export function topGaps(occupationSkills: readonly GapInputSkill[], ratings: Ratings): RankedGap[] {
  return rankGaps(occupationSkills, ratings)
    .filter((item) => item.gap > 0)
    .slice(0, TOP_GAPS);
}

/** Every skill rated and none below its target: show the "you've hit the target" message. */
export function allTargetsMet(occupationSkills: readonly GapInputSkill[], ratings: Ratings): boolean {
  const ranked = rankGaps(occupationSkills, ratings);
  return occupationSkills.length > 0 && ranked.length === occupationSkills.length && ranked.every((item) => item.gap === 0);
}

export const ALL_TARGETS_MET_MESSAGE = "You've hit the target level on every skill for this direction.";
