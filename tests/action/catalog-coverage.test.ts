import { describe, expect, it } from "vitest";
import { OCCUPATION_SKILLS, OCCUPATION_SKILLS_RELEASE, SKILLS } from "@/content/occupation-skills";
import { ONET_RELEASE } from "@/content/atlas/onet-details";
import { ATLAS_DATA, audienceData } from "@/features/atlas/graph";
describe("generated real O*NET catalog", () => {
  it("uses the same release and covers every visible O*NET occupation without fabricating items", () => {
    expect(OCCUPATION_SKILLS_RELEASE).toBe(ONET_RELEASE);
    const expected = audienceData(ATLAS_DATA).occupations.filter(item => item.provenance === "onet").map(item => `occ:onet:${item.onetCode}`).sort();
    expect(Object.keys(OCCUPATION_SKILLS).sort()).toEqual(expected);
    for (const list of Object.values(OCCUPATION_SKILLS)) {
      expect(list.length).toBeLessThanOrEqual(15);
      expect(new Set(list.map(skill => skill.skillId)).size).toBe(list.length);
      for (const skill of list) {
        expect(SKILLS[skill.skillId]).toBeDefined();
        expect(skill.importance).toBeGreaterThanOrEqual(1); expect(skill.importance).toBeLessThanOrEqual(5);
        expect(skill.targetLevel).toBeGreaterThanOrEqual(1); expect(skill.targetLevel).toBeLessThanOrEqual(5);
      }
    }
  });
  it("keeps the documented source gaps explicit until founder review resolves them", () => {
    const missing = Object.entries(OCCUPATION_SKILLS).filter(([, skills]) => skills.length < 8);
    expect(missing).toHaveLength(13);
    expect(Object.values(SKILLS).every(skill => skill.name.length > 0 && skill.description.length > 0)).toBe(true);
  });
});
