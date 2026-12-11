/**
 * Rows the seed writes from src/content/occupation-skills.ts (plan Z2). Pure; the script
 * scripts/seed-occupation-skills.ts owns database writes. This module only constructs O*NET rows;
 * it cannot read, overwrite or authorize replacement of founder records. The C database layer
 * must restrict upserts/deletes to actual O*NET source ownership. Re-running that layer is safe:
 * - catalogue skills are upserted by id; O*NET skills no longer in the content are marked
 *   inactive, never deleted, because students may have rated them;
 * - only O*NET-source occupation mappings may be replaced; founder mappings must remain.
 */
import type { OccupationSkill, SkillRecord } from "@/content/occupation-skills";

export type SkillSeedRow = { id: string; name: string; family: string; description: string; source: "onet"; onetElementId: string | null; active: true };
export type OccupationSkillSeedRow = { occupationId: string; skillId: string; importance: number; targetLevel: number };

export function skillSeedRows(skills: Readonly<Record<string, SkillRecord>>): SkillSeedRow[] {
  return Object.entries(skills)
    .map(([id, skill]) => {
      if (!/^onet:[a-z0-9.]+$/i.test(id) || !skill || typeof skill.name !== "string" || !skill.name.trim() ||
          typeof skill.family !== "string" || !skill.family.trim() || typeof skill.description !== "string") {
        throw new Error("Invalid O*NET catalog metadata.");
      }
      return ({
      id,
      name: skill.name,
      family: skill.family,
      description: skill.description,
      source: "onet" as const,
      onetElementId: id.startsWith("onet:") ? id.slice("onet:".length) : null,
      active: true as const,
    }); })
    .sort((left, right) => left.id < right.id ? -1 : left.id > right.id ? 1 : 0);
}

export function occupationSkillSeedRows(lists: Readonly<Record<string, readonly OccupationSkill[]>>, known: ReadonlySet<string>): OccupationSkillSeedRow[] {
  const rows: OccupationSkillSeedRow[] = [];
  for (const [occupationId, skills] of Object.entries(lists)) {
    if (!/^occ:onet:[0-9]{2}-[0-9]{4}[.][0-9]{2}$/.test(occupationId)) throw new Error("Invalid occupation id.");
    if (new Set(skills.map(skill => skill.skillId)).size !== skills.length) throw new Error("Duplicate occupation skill.");
    for (const skill of skills) {
      if (!/^onet:[a-z0-9.]+$/i.test(skill.skillId)) throw new Error("Only O*NET skill mappings are accepted.");
      if (!known.has(skill.skillId)) throw new Error(`${occupationId} lists ${skill.skillId}, which isn't in SKILLS`);
      if (![skill.importance, skill.targetLevel].every((value) => Number.isInteger(value) && value >= 1 && value <= 5)) {
        throw new Error(`${occupationId} ${skill.skillId}: importance and target level must be whole numbers 1-5`);
      }
      rows.push({ occupationId, skillId: skill.skillId, importance: skill.importance, targetLevel: skill.targetLevel });
    }
  }
  return rows.sort((a, b) => a.occupationId < b.occupationId ? -1 : a.occupationId > b.occupationId ? 1 : a.skillId < b.skillId ? -1 : a.skillId > b.skillId ? 1 : 0);
}

/** A human must approve this exact generated catalog after every visible occupation has 8–15 items. */
export function assertCatalogReady(lists: Readonly<Record<string, readonly OccupationSkill[]>>, approvedHash: string, actualHash: string) {
  if (!/^[a-f0-9]{64}$/.test(approvedHash) || approvedHash !== actualHash) throw new Error("Catalog sign-off is missing or stale.");
  if (!Object.keys(lists).length || Object.values(lists).some(skills => skills.length < 8 || skills.length > 15)) {
    throw new Error("Every visible occupation needs 8–15 reviewed skills before seeding.");
  }
}
