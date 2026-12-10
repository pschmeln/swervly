import { describe, expect, it } from "vitest";
import { allTargetsMet, gapFor, rankGaps, topGaps, TOP_GAPS, type GapInputSkill, type Ratings } from "@/features/action/gaps";
import { styleInstructions, styleProfile, styleTags, traitBand } from "@/features/action/style";
import { traitBand as profileTraitBand } from "@/features/profile/traits";
import type { TraitScores } from "@/features/profile/scoring";

// Ten skills of one occupation, importance and target level on the 1–5 scale.
const SKILLS: GapInputSkill[] = [
  { skillId: "onet:2.A.1.e", importance: 5, targetLevel: 4 },
  { skillId: "onet:2.A.2.a", importance: 4, targetLevel: 4 },
  { skillId: "onet:2.B.3.b", importance: 4, targetLevel: 5 },
  { skillId: "onet:2.B.3.e", importance: 3, targetLevel: 3 },
  { skillId: "onet:2.C.3.a", importance: 5, targetLevel: 5 },
  { skillId: "onet:2.C.3.b", importance: 4, targetLevel: 4 },
  { skillId: "onet:2.C.4.c", importance: 4, targetLevel: 3 },
  { skillId: "onet:2.C.4.a", importance: 3, targetLevel: 4 },
  { skillId: "onet:2.B.2.i", importance: 5, targetLevel: 4 },
  { skillId: "onet:2.A.1.a", importance: 3, targetLevel: 3 },
];
const ratingsFrom = (values: number[]): Ratings =>
  Object.fromEntries(SKILLS.map((skill, index) => [skill.skillId, values[index] as 1 | 2 | 3 | 4 | 5]));

const ALEX = ratingsFrom([2, 3, 1, 3, 2, 4, 3, 2, 1, 3]);
const BEA = ratingsFrom([4, 1, 4, 1, 4, 1, 1, 4, 4, 1]);
const CAL = ratingsFrom([1, 4, 2, 2, 1, 2, 2, 1, 3, 2]);

const scores = (extraversion: number, agreeableness: number, conscientiousness: number, neuroticism: number, openness: number): TraitScores => ({
  extraversion,
  agreeableness,
  conscientiousness,
  neuroticism,
  openness,
});

describe("gap ranking (Z4, D4)", () => {
  it("gap = importance × max(0, target − rating)", () => {
    expect(gapFor(5, 4, 2)).toBe(10);
    expect(gapFor(4, 3, 5)).toBe(0);
    expect(gapFor(3, 3, 3)).toBe(0);
  });

  it("sorts by gap, then importance, then id, and the same input always gives the same output", () => {
    const ranked = rankGaps(SKILLS, ALEX);
    for (let index = 1; index < ranked.length; index += 1) {
      const [previous, current] = [ranked[index - 1], ranked[index]];
      const inOrder =
        previous.gap > current.gap ||
        (previous.gap === current.gap && (previous.importance > current.importance || (previous.importance === current.importance && previous.skillId < current.skillId)));
      expect(inOrder).toBe(true);
    }
    expect(rankGaps([...SKILLS].reverse(), ALEX)).toEqual(ranked);
    expect(topGaps(SKILLS, ALEX)).toEqual(topGaps(SKILLS, ALEX));
  });

  it("three students with different ratings get different top 6 lists", () => {
    const tops = [ALEX, BEA, CAL].map((ratings) => topGaps(SKILLS, ratings).map((item) => item.skillId));
    for (const top of tops) expect(top).toHaveLength(TOP_GAPS);
    expect(new Set(tops.map((top) => top.join(","))).size).toBe(3);
  });

  it("top gaps hold only real gaps; unrated skills are neither gaps nor met", () => {
    const partial: Ratings = { "onet:2.A.1.e": 4, "onet:2.C.3.a": 3 };
    expect(topGaps(SKILLS, partial).map((item) => item.skillId)).toEqual(["onet:2.C.3.a"]);
    expect(allTargetsMet(SKILLS, partial)).toBe(false);
  });

  it("says every target is met only when every skill is rated at or above its target", () => {
    const atTarget = Object.fromEntries(SKILLS.map((skill) => [skill.skillId, skill.targetLevel as 1 | 2 | 3 | 4 | 5]));
    expect(allTargetsMet(SKILLS, atTarget)).toBe(true);
    expect(topGaps(SKILLS, atTarget)).toEqual([]);
    expect(allTargetsMet([], {})).toBe(false);
  });
});

describe("personality style profile (Z4, D11)", () => {
  it("groups each trait sum as low ≤ 9, mid 10–14, high ≥ 15", () => {
    expect([4, 9, 10, 14, 15, 20].map(traitBand)).toEqual(["low", "low", "mid", "mid", "high", "high"]);
  });

  it("maps each band to the fixed setting from the plan's table; mid is neutral", () => {
    const high = styleProfile(scores(18, 17, 16, 15, 19), ALEX);
    expect(high.settings).toEqual({ spec: "open_ended", plan: "detailed_plan", share: "demo_presentation", framing: "helping_people", pacing: "more_checkpoints" });
    const low = styleProfile(scores(6, 7, 8, 9, 5), ALEX);
    expect(low.settings).toEqual({ spec: "clear_spec", plan: "short_sprints", share: "solo_writeup", framing: "benchmark", pacing: "bigger_chunks" });
    const mid = styleProfile(scores(12, 12, 12, 12, 12), ALEX);
    expect(Object.values(mid.settings).every((value) => value === "neutral")).toBe(true);
    expect(styleTags(mid)).toEqual([]);
    expect(styleInstructions(mid)).toEqual([]);
  });

  it("without a quiz, every setting is neutral and there is no archetype", () => {
    const profile = styleProfile(null, ALEX);
    expect(profile.bands).toBeNull();
    expect(profile.archetype).toBeNull();
    expect(Object.values(profile.settings).every((value) => value === "neutral")).toBe(true);
  });

  it("lists the strong skills (rated 4 or 5) and the archetype name", () => {
    const profile = styleProfile(scores(18, 17, 16, 15, 19), ALEX);
    expect(profile.strongSkillIds).toEqual(["onet:2.C.3.b"]); // Alex rated only this one 4
    expect(typeof profile.archetype).toBe("string");
    expect(profile.archetype!.length).toBeGreaterThan(0);
  });

  it("same ratings, different Big Five: different style profiles and the same top 6", () => {
    const outgoing = styleProfile(scores(19, 18, 6, 16, 18), ALEX);
    const reserved = styleProfile(scores(5, 6, 18, 6, 7), ALEX);
    expect(outgoing.settings).not.toEqual(reserved.settings);
    expect(styleInstructions(outgoing)).not.toEqual(styleInstructions(reserved));
    // The gap ranking never sees personality, so the targets can't move.
    expect(topGaps(SKILLS, ALEX)).toEqual(topGaps(SKILLS, ALEX));
    expect(outgoing.strongSkillIds).toEqual(reserved.strongSkillIds);
  });

  it("D11: the profile carries no target skills, hours, weeks or levels", () => {
    const profile = styleProfile(scores(19, 18, 6, 16, 18), ALEX);
    expect(Object.keys(profile).sort()).toEqual(["archetype", "bands", "settings", "strongSkillIds", "version"]);
    expect(Object.keys(profile.settings).sort()).toEqual(["framing", "pacing", "plan", "share", "spec"]);
    // styleProfile's inputs hold no occupation skills, hours or weeks, so it can't change them.
    expect(styleProfile.length).toBe(2);
  });

  it("the same input always gives the same profile", () => {
    expect(styleProfile(scores(11, 16, 9, 12, 15), BEA)).toEqual(styleProfile(scores(11, 16, 9, 12, 15), BEA));
  });

  it("tags use plain words, one per non-neutral setting", () => {
    expect(styleTags(styleProfile(scores(6, 12, 16, 12, 19), CAL))).toEqual(["open-ended", "detailed-plan", "solo-writeup"]);
  });
});

it("invalid Big Five sums use the neutral profile instead of classifying ability", () => {
  for (const bad of [NaN, Infinity, 0, 21, 4.5]) {
    const profile = styleProfile(scores(bad, 12, 12, 12, 12), { invalid: 100, good: 4 });
    expect(profile.bands).toBeNull();
    expect(profile.archetype).toBeNull();
    expect(new Set(Object.values(profile.settings))).toEqual(new Set(["neutral"]));
    expect(profile.strongSkillIds).toEqual(["good"]);
  }
});

describe("independent review runtime boundaries", () => {
  const skill = { skillId: "x", importance: 4, targetLevel: 3 };
  const unsafeRatings = (value: unknown) => ({ x: value }) as Ratings;
  it("invalid ratings are unrated and cannot make allTargetsMet true", () => {
    for (const value of [NaN, Infinity, -Infinity, 0, 6, 2.5, "5", true, null, undefined]) {
      expect(rankGaps([skill], unsafeRatings(value))).toEqual([]);
      expect(topGaps([skill], unsafeRatings(value))).toEqual([]);
      expect(allTargetsMet([skill], unsafeRatings(value))).toBe(false);
      expect(() => gapFor(4, 3, value as number)).toThrow();
    }
    for (const rating of [1, 2, 3, 4, 5]) expect(rankGaps([skill], unsafeRatings(rating))).toHaveLength(1);
  });
  it("rejects invalid importance and target levels even when no rating exists", () => {
    for (const value of [NaN, Infinity, 0, 6, 2.5, "4"]) {
      for (const field of ["importance", "targetLevel"]) {
        const invalid = { ...skill, [field]: value } as GapInputSkill;
        expect(() => rankGaps([invalid], {})).toThrow();
        expect(() => allTargetsMet([invalid], { x: 5 })).toThrow();
      }
      expect(() => gapFor(value as number, 3, 2)).toThrow();
      expect(() => gapFor(4, value as number, 2)).toThrow();
    }
  });
  it("rejects duplicate skill IDs including identical rows", () => {
    for (const second of [skill, { ...skill, targetLevel: 5 }]) {
      expect(() => rankGaps([skill, second], { x: 5 })).toThrow(/duplicate/i);
      expect(() => allTargetsMet([skill, second], { x: 5 })).toThrow(/duplicate/i);
    }
    expect(() => rankGaps([{ ...skill, skillId: " " }], {})).toThrow();
  });
  it("ignores inherited ratings, including Object.prototype names", () => {
    const inherited: Ratings = Object.create({ x: 5 });
    expect(rankGaps([skill], inherited)).toEqual([]);
    expect(allTargetsMet([skill], inherited)).toBe(false);
    expect(rankGaps([{ ...skill, skillId: "toString" }], {})).toEqual([]);
    expect(styleProfile(null, inherited).strongSkillIds).toEqual([]);
    const own: Ratings = Object.assign(Object.create(null), { x: 5 });
    expect(allTargetsMet([skill], own)).toBe(true);
  });
  it("keeps instruction order across JSONB-like key reordering and JSON round trips", () => {
    const profile = styleProfile(scores(18, 17, 16, 15, 19), ALEX);
    const roundTrip = JSON.parse(JSON.stringify(profile));
    roundTrip.settings = Object.fromEntries(Object.entries(roundTrip.settings).sort(([a], [b]) => a < b ? -1 : 1));
    expect(styleInstructions(roundTrip)).toEqual(styleInstructions(profile));
    expect(styleInstructions(roundTrip)).toEqual([
      "Keep the project open-ended and include a 'choose your own twist' step.",
      "Give a detailed plan and make documentation part of the deliverable.",
      "Include a demo, a short presentation, or an interview with a working engineer.",
      "Frame it around helping a real person or group.",
      "Use more checkpoints, a small first week, and an 'if you're stuck' fallback for each week.",
    ]);
    expect(styleTags(roundTrip)).toEqual(styleTags(profile));
    expect(rankGaps(JSON.parse(JSON.stringify(SKILLS)), JSON.parse(JSON.stringify(ALEX)))).toEqual(rankGaps(SKILLS, ALEX));
  });
  it("accepts only own integer strong-skill ratings 4 and 5", () => {
    const ratings = { a: 4, z: 5, below: 3, fraction: 4.5, over: 6, nan: NaN, inf: Infinity, text: "4" } as unknown as Record<string, number>;
    expect(styleProfile(null, ratings).strongSkillIds).toEqual(["a", "z"]);
  });
});

it("documents Action/Profile disagreement at 10 without changing either contract", () => {
  expect([9, 10, 11, 14, 15].map(traitBand)).toEqual(["low", "mid", "mid", "mid", "high"]);
  expect([9, 10, 11, 14, 15].map(profileTraitBand)).toEqual(["low", "low", "middle", "middle", "high"]);
});