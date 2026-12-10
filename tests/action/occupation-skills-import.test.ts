import { describe, expect, it } from "vitest";
import {
  buildOccupationSkills,
  familyFor,
  MAX_SKILLS_PER_OCCUPATION,
  renderOccupationSkillsModule,
  renderSkillsReview,
  targetLevelFromOnet,
} from "@/features/action/occupation-skills-import";

const HEADER =
  "O*NET-SOC Code,Title,Element ID,Element Name,Scale ID,Scale Name,Data Value,N,Standard Error,Lower CI Bound,Upper CI Bound,Recommend Suppress,Not Relevant,Date,Domain Source";
const ME = "17-2141.00";
const row = (code: string, id: string, name: string, scale: "IM" | "LV", value: number, suppress = "N", notRelevant = "") =>
  `${code},T,${id},${name},${scale},x,${value.toFixed(2)},8,0,0,0,${suppress},${notRelevant},08/2025,Analyst`;
const pair = (code: string, id: string, name: string, im: number, lv: number) => [row(code, id, name, "IM", im), row(code, id, name, "LV", lv)];

const ESSENTIAL = [
  HEADER,
  ...pair(ME, "2.A.1.e", "Mathematics", 4.25, 4.8),
  ...pair(ME, "2.A.1.a", "Reading Comprehension", 4.0, 4.0),
  ...pair(ME, "2.A.2.a", "Critical Thinking", 3.5, 4.0), // exactly the threshold: kept
  ...pair(ME, "2.A.1.d", "Speaking", 3.49, 3.0), // just under: dropped
  // Suppressed importance: dropped.
  row(ME, "2.A.1.b", "Active Listening", "IM", 4.9, "Y"),
  row(ME, "2.A.1.b", "Active Listening", "LV", 4.0),
  ...pair("99-0000.00", "2.A.1.e", "Mathematics", 5, 7), // not a wanted occupation
].join("\n");
const TRANSFERABLE = [
  HEADER,
  ...pair(ME, "2.B.3.b", "Technology Design", 3.9, 3.2),
  // Level marked Not Relevant: dropped (no target level).
  row(ME, "2.B.1.a", "Social Perceptiveness", "IM", 3.8),
  row(ME, "2.B.1.a", "Social Perceptiveness", "LV", 0, "N", "Y"),
  // Importance only, no level row: dropped.
  row(ME, "2.B.5.a", "Time Management", "IM", 3.7),
].join("\n");
const KNOWLEDGE = [
  HEADER,
  ...pair(ME, "2.C.3.a", "Engineering and Technology", 4.6, 6.1),
  ...pair(ME, "2.C.3.b", "Design", 4.6, 5.0),
  ...pair(ME, "2.C.10", "Transportation", 3.6, 1.2),
  ...pair(ME, "2.C.1.a", "Administration and Management", 3.6, 2.9),
].join("\n");
const CONTENT_MODEL = [
  "Element ID,Element Name,Description",
  '2.A.1.e,Mathematics,"Using mathematics to solve problems."',
  "2.C.3.b,Design,Knowledge of design techniques.",
].join("\n");
const FILES = { essentialSkills: ESSENTIAL, transferableSkills: TRANSFERABLE, knowledge: KNOWLEDGE, contentModel: CONTENT_MODEL };

describe("O*NET → occupation skill lists (Z1)", () => {
  it("converts O*NET Level 0–7 to target levels 1–5 at the plan's boundaries", () => {
    expect([0, 1.4, 1.5, 2.9, 3, 4.4, 4.5, 5.9, 6, 7].map(targetLevelFromOnet)).toEqual([1, 1, 2, 2, 3, 3, 4, 4, 5, 5]);
  });

  it("names families in plain words and never matches 2.C.1 against 2.C.10", () => {
    expect(familyFor("2.C.10", "knowledge")).toBe("Transportation");
    expect(familyFor("2.C.1.a", "knowledge")).toBe("Business");
    expect(familyFor("2.B.3.b", "skill")).toBe("Technical skills");
    expect(familyFor("9.9.9", "skill")).toBe("Other skills");
  });

  it("keeps Importance ≥ 3.5 with a usable Level; drops suppressed, not-relevant, level-less and other occupations", () => {
    const { lists } = buildOccupationSkills([ME], FILES);
    expect(lists).toHaveLength(1);
    // Importance desc, then Level desc, then name. Speaking (3.49), Active Listening (suppressed),
    // Social Perceptiveness (Level not relevant) and Time Management (no Level) are gone.
    expect(lists[0].skills.map((skill) => skill.name)).toEqual([
      "Engineering and Technology", // 4.6, Level 6.1
      "Design", // 4.6, Level 5.0
      "Mathematics", // 4.25
      "Reading Comprehension", // 4.0
      "Technology Design", // 3.9
      "Administration and Management", // 3.6, Level 2.9
      "Transportation", // 3.6, Level 1.2
      "Critical Thinking", // exactly 3.5
    ]);
  });

  it("orders by Importance, then Level, then name, and records rounded importance, target level, family, kind and description", () => {
    const [list] = buildOccupationSkills([ME], FILES).lists;
    expect(list.skills.slice(0, 3).map((skill) => skill.id)).toEqual(["onet:2.C.3.a", "onet:2.C.3.b", "onet:2.A.1.e"]);
    const math = list.skills.find((skill) => skill.id === "onet:2.A.1.e")!;
    expect(math).toMatchObject({ importance: 4, targetLevel: 4, family: "Reading, writing and math", kind: "skill", description: "Using mathematics to solve problems." });
    expect(list.skills.find((skill) => skill.id === "onet:2.C.3.a")).toMatchObject({ importance: 5, targetLevel: 5, kind: "knowledge", description: "" });
    expect(list.skills.find((skill) => skill.id === "onet:2.C.10")).toMatchObject({ targetLevel: 1, family: "Transportation" });
  });

  it("caps each occupation at 15 and reports occupations with fewer than 8", () => {
    const many = [HEADER, ...Array.from({ length: 20 }, (_, index) => pair(ME, `2.C.4.${index}`, `Item ${String(index).padStart(2, "0")}`, 4, 3)).flat()].join("\n");
    const { lists, tooFew } = buildOccupationSkills([ME, "17-2071.00"], { essentialSkills: HEADER, transferableSkills: HEADER, knowledge: many });
    expect(lists.find((list) => list.onetCode === ME)!.skills).toHaveLength(MAX_SKILLS_PER_OCCUPATION);
    expect(tooFew).toEqual([{ onetCode: "17-2071.00", count: 0 }]);
  });

  it("renders a stable module keyed by occupation node id, with one record per skill id", () => {
    const { lists } = buildOccupationSkills([ME], FILES);
    const first = renderOccupationSkillsModule(lists, "31.0");
    expect(renderOccupationSkillsModule(buildOccupationSkills([ME], FILES).lists, "31.0")).toBe(first);
    expect(first).toContain('export const OCCUPATION_SKILLS_RELEASE: string | null = "31.0";');
    expect(first).toContain('"occ:onet:17-2141.00": [');
    expect(first).toContain('{ skillId: "onet:2.C.3.a", importance: 5, targetLevel: 5 },');
    expect(first.match(/"onet:2\.A\.1\.e": \{ name:/g)).toHaveLength(1);
  });

  it("writes a review table per occupation with the raw O*NET values and a sign-off line", () => {
    const { lists, tooFew } = buildOccupationSkills([ME], FILES);
    const review = renderSkillsReview(lists, new Map([[ME, "Mechanical Engineers"]]), tooFew, "31.0");
    expect(review).toContain("## Mechanical Engineers (17-2141.00)");
    expect(review).toContain("| Mathematics | Reading, writing and math | 4 (4.25) | 4 (4.80) | |");
    expect(review).toContain("Below 8 items: none.");
    expect(review).toContain("Signed off by:");
  });
});

describe("source integrity boundaries", () => {
  it("ignores blank and out-of-range source measurements", () => {
    const invalid = [HEADER,
      ...pair(ME, "2.A.bad", "Impossible importance", 9, 4),
      ...pair(ME, "2.A.bad2", "Impossible level", 4, 8),
      row(ME, "2.A.blank", "Missing level", "IM", 4),
      row(ME, "2.A.blank", "Missing level", "LV", 0).replace(",0.00,", ",,"),
    ].join("\n");
    expect(buildOccupationSkills([ME], { essentialSkills: invalid, transferableSkills: HEADER, knowledge: HEADER }).lists[0].skills).toEqual([]);
  });
  it("refuses contradictory duplicate ratings rather than picking whichever came last", () => {
    const conflict = [HEADER, ...pair(ME, "2.A.1.e", "Math", 4, 3), row(ME, "2.A.1.e", "Math", "IM", 5)].join("\n");
    expect(() => buildOccupationSkills([ME], { essentialSkills: conflict, transferableSkills: HEADER, knowledge: HEADER })).toThrow("Conflicting");
  });
});

describe("independent review regressions", () => {
  const files = (rows: string[], extra: Partial<typeof FILES> = {}) => ({
    essentialSkills: [HEADER, ...rows].join("\n"), transferableSkills: HEADER, knowledge: HEADER, ...extra,
  });
  it("requires Not Relevant even if every row otherwise looks valid", () => {
    const csv = [HEADER, ...pair(ME, "x", "Math", 4, 3)].join("\n").split("\n").map(line => line.split(",").filter((_, i) => i !== 12).join(",")).join("\n");
    expect(() => buildOccupationSkills([ME], files([], { essentialSkills: csv }))).toThrow("Not Relevant");
  });
  it("rejects malformed CSV and blank identifiers or names", () => {
    for (const csv of ['Element ID,Element Name\nx,"unterminated', HEADER + "\nx,y", HEADER + '\nx,"bad"tail']) {
      expect(() => buildOccupationSkills([ME], files([], { essentialSkills: csv }))).toThrow();
    }
    for (const [id, name] of [[" ", "Math"], ["x", " "]]) {
      expect(() => buildOccupationSkills([ME], files(pair(ME, id, name, 4, 3)))).toThrow(/blank/i);
    }
  });
  it("trims field boundaries consistently without changing source measurements or interior text", () => {
    const csv = [HEADER, ...pair(ME, "x", "Math  skills", 4.25, 3.75)].map(line => line.split(",").map(value => " " + value + " ").join(",")).join("\n");
    const result = buildOccupationSkills([" " + ME + " "], files([], { essentialSkills: csv }));
    expect(result.lists[0].skills[0]).toMatchObject({ id: "onet:x", name: "Math  skills", onetImportance: 4.25, onetLevel: 3.75 });
  });
  it("skips nonnumeric and suppressed measurements, including whitespace around flags", () => {
    for (const bad of ["NaN", "Infinity", "nope", " "]) {
      const input = files([row(ME, "x", "Math", "IM", 4), row(ME, "x", "Math", "LV", 3).replace(",3.00,", "," + bad + ",")]);
      expect(buildOccupationSkills([ME], input).lists[0].skills).toEqual([]);
    }
    for (const flags of [[" Y ", ""], ["N", " Y "]]) {
      expect(buildOccupationSkills([ME], files([row(ME, "x", "Math", "IM", 4), row(ME, "x", "Math", "LV", 3, flags[0], flags[1])])).lists[0].skills).toEqual([]);
    }
  });
  it("accepts equal-value duplicate IDs without duplicating skills", () => {
    const rows = pair(ME, "x", "Math", 4, 3);
    expect(buildOccupationSkills([ME], files([...rows, ...rows], { transferableSkills: [HEADER, ...rows].join("\n") })).lists[0].skills).toHaveLength(1);
  });
  it("rejects name conflicts across rows, files and occupations, even filtered records", () => {
    const original = pair(ME, "x", "Math", 4, 3);
    for (const extra of [
      files([...original, row(ME, "x", "Other", "IM", 4)]),
      files(original, { transferableSkills: [HEADER, ...pair(ME, "x", "Other", 4, 3)].join("\n") }),
      files([...original, row("other", "x", "Other", "IM", 4, "Y")]),
    ]) expect(() => buildOccupationSkills([ME], extra)).toThrow(/Conflicting.*name/);
  });
  it("rejects kind conflicts rather than choosing a file", () => {
    expect(() => buildOccupationSkills([ME], files(pair(ME, "x", "Math", 4, 3), {
      knowledge: [HEADER, ...pair("other", "x", "Math", 4, 3)].join("\n"),
    }))).toThrow(/Conflicting.*kind/);
  });
  it("checks content names and descriptions, allowing only identical duplicates", () => {
    const rows = pair(ME, "x", "Math", 4, 3);
    const content = "Element ID,Element Name,Description\nx,Math,First\n";
    expect(buildOccupationSkills([ME], files(rows, { contentModel: content + "x,Math,First" })).lists[0].skills[0].description).toBe("First");
    for (const duplicate of ["x,Math,Second", "x,Other,First", "x,Math,"]) {
      expect(() => buildOccupationSkills([ME], files(rows, { contentModel: content + duplicate }))).toThrow(/Conflicting/);
    }
    expect(() => buildOccupationSkills([ME], files(rows, { contentModel: "Element ID,Element Name,Description\nx,Other,First" }))).toThrow(/Conflicting.*name/);
  });
  it("uses fixed UTF-16 name ordering then ID for exact ties, independent of row order", () => {
    const rows = [...pair(ME, "z", "Same", 4, 3), ...pair(ME, "a", "Same", 4, 3), ...pair(ME, "u", "Ä", 4, 3)];
    const a = buildOccupationSkills([ME], files(rows));
    const b = buildOccupationSkills([ME], files([...rows].reverse()));
    expect(a).toEqual(b);
    expect(a.lists[0].skills.map(s => s.id)).toEqual(["onet:a", "onet:z", "onet:u"]);
    expect(renderSkillsReview(a.lists, new Map(), a.tooFew, "31.0")).toBe(renderSkillsReview(b.lists, new Map(), b.tooFew, "31.0"));
    expect(renderSkillsReview(a.lists, new Map(), a.tooFew, "31.0")).toContain(ME + " (3)");
  });
  it("rendering also rejects conflicting metadata across occupation lists", () => {
    const a = buildOccupationSkills([ME], files(pair(ME, "x", "Math", 4, 3))).lists[0];
    for (const change of [{ name: "Other" }, { kind: "knowledge" as const }, { description: "Other" }]) {
      const lists = [a, { onetCode: "other", skills: [{ ...a.skills[0], ...change }] }];
      expect(() => renderOccupationSkillsModule(lists, "31.0")).toThrow(/Conflicting/);
      expect(() => renderSkillsReview(lists, new Map(), [], "31.0")).toThrow(/Conflicting/);
    }
  });
});

it("preserves quoted CSV punctuation, multiline descriptions and equal measurements", () => {
  const rows = pair(ME, "x", '"Math, ""exact"""', 4.25, 3.75);
  const files = { essentialSkills: [HEADER, ...rows, ...rows].join("\r\n"), transferableSkills: HEADER, knowledge: HEADER,
    contentModel: 'Element ID,Element Name,Description\r\nx,"Math, ""exact""","First line\nsecond line"' };
  const result = buildOccupationSkills([ME], files);
  expect(result.lists[0].skills[0]).toMatchObject({ name: 'Math, "exact"', description: "First line\nsecond line", onetImportance: 4.25, onetLevel: 3.75 });
});

it("rejects duplicate headers and a provided empty content model", () => {
  const files = { essentialSkills: HEADER, transferableSkills: HEADER, knowledge: HEADER };
  expect(() => buildOccupationSkills([ME], { ...files, essentialSkills: HEADER + ",Element ID" })).toThrow(/Duplicate/);
  expect(() => buildOccupationSkills([ME], { ...files, contentModel: "" })).toThrow(/Empty/);
});