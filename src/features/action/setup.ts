import { OCCUPATION_SKILLS, SKILLS } from "@/content/occupation-skills";
import { atlasGraph } from "@/features/atlas/graph";
import { levelOf } from "@/features/atlas/types";
import type { SetupSkillView } from "@/features/action/setup-rules";

const OCCUPATION_ID = /^occ:onet:[0-9]{2}-[0-9]{4}[.][0-9]{2}$/;

/**
 * Skills follow the chosen career. An occupation uses its own list. A specialization
 * uses its primary occupation, which is the closest official career in the map.
 */
export function occupationIdForDirection(nodeId: string): string | null {
  const level = levelOf(nodeId);
  if (level === "occupation") return OCCUPATION_ID.test(nodeId) ? nodeId : null;
  if (level !== "specialization") return null;
  const specialization = atlasGraph().data.specializations.find((item) => item.id === nodeId);
  const primary = specialization?.occupations.find((item) => item.primary) ?? specialization?.occupations[0];
  return primary && OCCUPATION_ID.test(primary.id) ? primary.id : null;
}

export function skillRecord(skillId: string): { name: string; family: string; description: string } | null {
  const skill = SKILLS[skillId];
  if (!skill) return null;
  return { name: skill.name, family: skill.family, description: skill.description };
}

/** The direction's skills, in content order, with no ratings applied yet. */
export function skillsForOccupation(occupationId: string | null): SetupSkillView[] {
  if (!occupationId) return [];
  const links = OCCUPATION_SKILLS[occupationId];
  if (!links) return [];
  return links.flatMap((link) => {
    const skill = SKILLS[link.skillId];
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
