import { describe, expect, it, vi } from "vitest";
import { DIRECTION_SKILL_CATALOG, DIRECTION_SKILLS } from "@/content/direction-skills";
import { SPECIALIZATIONS } from "@/content/atlas/taxonomy";

vi.mock("server-only", () => ({}));

const { directionSkillLinks, skillRecord, skillSpecializationFor, skillsForDirection } = await import("@/features/action/setup");

describe("direction skill lists (draft, Dec 15, 2026)", () => {
  it("gives every Atlas specialization 8 different catalog skills with importance and target 1-5", () => {
    expect(Object.keys(DIRECTION_SKILLS).sort()).toEqual(SPECIALIZATIONS.map((item) => item.id).sort());
    for (const [spec, links] of Object.entries(DIRECTION_SKILLS)) {
      expect(links, spec).toHaveLength(8);
      expect(new Set(links.map((link) => link.skillId)).size, spec).toBe(8);
      for (const link of links) {
        expect(DIRECTION_SKILL_CATALOG[link.skillId], `${spec} ${link.skillId}`).toBeTruthy();
        expect(Number.isInteger(link.importance) && link.importance >= 1 && link.importance <= 5).toBe(true);
        expect(Number.isInteger(link.targetLevel) && link.targetLevel >= 1 && link.targetLevel <= 5).toBe(true);
      }
    }
  });

  it("uses every catalog skill somewhere, with a one-line description", () => {
    const used = new Set(Object.values(DIRECTION_SKILLS).flat().map((link) => link.skillId));
    for (const [id, skill] of Object.entries(DIRECTION_SKILL_CATALOG)) {
      expect(used.has(id), id).toBe(true);
      expect(id).toMatch(/^sk:[a-z0-9-]+$/);
      expect(skill.description).toMatch(/^[A-Z].*\.$/);
      expect(skill.description).not.toMatch(/\n/);
    }
  });

  it("maps every occupation in the map to a specialization with a list", () => {
    for (const spec of SPECIALIZATIONS) {
      for (const occ of spec.occupations) {
        expect(directionSkillLinks(occ.id).length, occ.id).toBe(8);
      }
    }
    const primaryOf = SPECIALIZATIONS.find((spec) => spec.occupations.some((occ) => occ.primary));
    const occ = primaryOf!.occupations.find((item) => item.primary)!.id;
    expect(skillSpecializationFor(occ)).toBe(primaryOf!.id);
    expect(directionSkillLinks("dom:engineering")).toEqual([]);
    expect(directionSkillLinks(null)).toEqual([]);
  });

  it("circuit and hardware design rates circuit skills, not generic O*NET ones", () => {
    const names = skillsForDirection("spec:circuit-hardware").map((skill) => skill.name);
    expect(names).toContain("Circuit analysis");
    expect(names).toContain("PCB design");
    for (const generic of ["Active Learning", "Equipment Maintenance", "Mathematics"]) expect(names).not.toContain(generic);
  });

  it("names both new skills and older O*NET skills students already rated", () => {
    expect(skillRecord("sk:pcb-design")).toMatchObject({ name: "PCB design", source: "founder", onetElementId: null });
    expect(skillRecord("onet:2.A.1.e")).toMatchObject({ source: "onet", onetElementId: "2.A.1.e" });
    expect(skillRecord("sk:not-a-skill")).toBeNull();
  });
});
