import { describe, expect, it } from "vitest";
import { occupationSkillSeedRows, skillSeedRows } from "@/features/action/skill-seed";

describe("occupation skill seed (Z2)", () => {
  it("turns the content into catalogue rows with the O*NET element id, sorted", () => {
    expect(skillSeedRows({ "onet:2.C.3.b": { name: "Design", family: "Engineering and technology", description: "d" }, "onet:2.A.1.e": { name: "Mathematics", family: "F", description: "" } })).toEqual([
      { id: "onet:2.A.1.e", name: "Mathematics", family: "F", description: "", source: "onet", onetElementId: "2.A.1.e", active: true },
      { id: "onet:2.C.3.b", name: "Design", family: "Engineering and technology", description: "d", source: "onet", onetElementId: "2.C.3.b", active: true },
    ]);
  });

  it("refuses a list that names an unknown skill or a level outside 1–5", () => {
    const known = new Set(["onet:2.A.1.e"]);
    expect(occupationSkillSeedRows({ "occ:onet:17-2141.00": [{ skillId: "onet:2.A.1.e", importance: 4, targetLevel: 3 }] }, known)).toEqual([
      { occupationId: "occ:onet:17-2141.00", skillId: "onet:2.A.1.e", importance: 4, targetLevel: 3 },
    ]);
    expect(() => occupationSkillSeedRows({ "occ:onet:17-2141.00": [{ skillId: "onet:x", importance: 4, targetLevel: 3 }] }, known)).toThrow(/isn't in SKILLS/);
    expect(() => occupationSkillSeedRows({ "occ:onet:17-2141.00": [{ skillId: "onet:2.A.1.e", importance: 6, targetLevel: 3 }] }, known)).toThrow(/1-5/);
  });
});

it("blocks missing/stale approval and partial coverage before any seed write", async () => {
  const { assertCatalogReady } = await import("@/features/action/skill-seed");
  const hash = "a".repeat(64);
  const full = { "occ:onet:17-2141.00": Array.from({ length: 8 }, (_, i) => ({ skillId: "onet:" + i, importance: 4, targetLevel: 3 })) };
  expect(() => assertCatalogReady(full, "", hash)).toThrow("sign-off");
  expect(() => assertCatalogReady(full, "b".repeat(64), hash)).toThrow("stale");
  expect(() => assertCatalogReady({ "occ:onet:17-2141.00": [] }, hash, hash)).toThrow("8–15");
  expect(() => assertCatalogReady(full, hash, hash)).not.toThrow();
});

it("rejects malformed catalog metadata and keeps deterministic seed order", () => {
  const record = { name: "Math", family: "Math", description: "" };
  const invalids: Parameters<typeof skillSeedRows>[0][] = [{ "": record }, { "founder:x": record }, { "onet:x": { ...record, name: " " } }];
  for (const invalid of invalids) {
    expect(() => skillSeedRows(invalid)).toThrow();
  }
  const a = { "occ:onet:17-2141.00": [{ skillId: "onet:b", importance: 4, targetLevel: 3 }], "occ:onet:15-1251.00": [{ skillId: "onet:a", importance: 4, targetLevel: 3 }] };
  const b = Object.fromEntries(Object.entries(a).reverse());
  expect(occupationSkillSeedRows(a, new Set(["onet:a", "onet:b"]))).toEqual(occupationSkillSeedRows(b, new Set(["onet:a", "onet:b"])));
});
