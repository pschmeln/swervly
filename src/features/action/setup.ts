import { DIRECTION_SKILL_CATALOG, DIRECTION_SKILLS, type DirectionSkillLink } from "@/content/direction-skills";
import { SPECIALIZATIONS } from "@/content/atlas/taxonomy";
import { SKILLS } from "@/content/occupation-skills";
import { atlasGraph } from "@/features/atlas/graph";
import { levelOf } from "@/features/atlas/types";
import type { SetupSkillView } from "@/features/action/setup-rules";

const OCCUPATION_ID = /^occ:onet:[0-9]{2}-[0-9]{4}[.][0-9]{2}$/;

/**
 * The closest official occupation for a chosen career: an occupation itself, or a specialization's
 * primary occupation. Stored on the plan for advisors and stats; skills no longer depend on it.
 */
export function occupationIdForDirection(nodeId: string): string | null {
  const level = levelOf(nodeId);
  if (level === "occupation") return OCCUPATION_ID.test(nodeId) ? nodeId : null;
  if (level !== "specialization") return null;
  const specialization = atlasGraph().data.specializations.find((item) => item.id === nodeId);
  const primary = specialization?.occupations.find((item) => item.primary) ?? specialization?.occupations[0];
  return primary && OCCUPATION_ID.test(primary.id) ? primary.id : null;
}

/**
 * The specialization whose skill list a chosen career uses: the specialization itself, or for an
 * occupation the specialization it is the primary occupation of (else the first that lists it).
 */
export function skillSpecializationFor(nodeId: string): string | null {
  const level = levelOf(nodeId);
  // The full content list, not atlasGraph(): that one hides families the current audience doesn't see.
  const specializations = SPECIALIZATIONS;
  if (level === "specialization") return specializations.some((item) => item.id === nodeId) ? nodeId : null;
  if (level !== "occupation") return null;
  const primary = specializations.find((item) => item.occupations.some((occ) => occ.id === nodeId && occ.primary));
  const any = primary ?? specializations.find((item) => item.occupations.some((occ) => occ.id === nodeId));
  return any?.id ?? null;
}

/** The chosen career's skill list (content order), or [] when it has none. */
export function directionSkillLinks(nodeId: string | null | undefined): readonly DirectionSkillLink[] {
  if (!nodeId) return [];
  const specialization = skillSpecializationFor(nodeId);
  return specialization ? DIRECTION_SKILLS[specialization] ?? [] : [];
}

/**
 * Name, family and description for a skill id: a direction skill ("sk:…"), or an older O*NET
 * skill ("onet:…") that a student rated before Dec 15, 2026. source is what action_skills stores.
 */
export function skillRecord(
  skillId: string,
): { name: string; family: string; description: string; source: "founder" | "onet"; onetElementId: string | null } | null {
  const direction = DIRECTION_SKILL_CATALOG[skillId];
  if (direction) {
    return { name: direction.name, family: direction.family, description: direction.description, source: "founder", onetElementId: null };
  }
  const onet = SKILLS[skillId];
  if (onet) {
    return {
      name: onet.name,
      family: onet.family,
      description: onet.description,
      source: "onet",
      onetElementId: skillId.startsWith("onet:") ? skillId.slice("onet:".length) : null,
    };
  }
  return null;
}

/** The chosen career's skills, in content order, with no ratings applied yet. */
export function skillsForDirection(nodeId: string | null | undefined): SetupSkillView[] {
  return directionSkillLinks(nodeId).flatMap((link) => {
    const skill = DIRECTION_SKILL_CATALOG[link.skillId];
    if (!skill) return [];
    return [{
      skillId: link.skillId,
      name: skill.name,
      family: skill.family,
      description: skill.description,
      rating: null,
    }];
  });
}
