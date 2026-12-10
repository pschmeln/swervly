/**
 * Personality style profile for a project (plan Z4, D11). Pure code, no AI.
 *
 * D11: personality changes the style, not the bar. This profile decides a project's shape,
 * framing and pacing only. It never takes or returns target skills, hours, weeks or levels, so
 * those stay the same for every personality (tests/action/gaps-style.test.ts checks this).
 *
 * Each Big Five sum (Mini-IPIP, 4–20) is grouped as low ≤ 9, mid 10–14 or high ≥ 15. A mid
 * score, or no quiz at all, gives the neutral setting for that trait.
 * Contract discrepancy: Profile traits.ts uses low <= 10, middle 11–14, high >= 15.
 * Action v1 intentionally retains D11 thresholds; archetype still uses Profile rules.
 * Score 10 is therefore mid here but low in Profile. Unification needs a separate approved contract.
 */
import { TRAITS, type Trait } from "@/content/mini-ipip";
import { archetypeFor } from "@/features/profile/archetype";
import type { TraitScores } from "@/features/profile/scoring";

export const STYLE_PROFILE_VERSION = 1;

export type TraitBand = "low" | "mid" | "high";

export type StyleSettings = {
  /** Openness: low → clear spec with a reference design; high → open-ended with a "choose your own twist" step. */
  spec: "clear_spec" | "neutral" | "open_ended";
  /** Conscientiousness: low → short sprints, a visible win every week, light docs; high → detailed plan, docs in the deliverable. */
  plan: "short_sprints" | "neutral" | "detailed_plan";
  /** Extraversion: low → solo build with a written write-up; high → a demo, presentation or interview with an engineer. */
  share: "solo_writeup" | "neutral" | "demo_presentation";
  /** Agreeableness: low → benchmark framing (hit a target, optimize); high → helping a real person or group. */
  framing: "benchmark" | "neutral" | "helping_people";
  /** Neuroticism: low → bigger chunks, a stretch goal from week 1; high → more checkpoints, small first week, "if you're stuck" fallbacks. */
  pacing: "bigger_chunks" | "neutral" | "more_checkpoints";
};

export type StyleProfile = {
  version: typeof STYLE_PROFILE_VERSION;
  bands: Record<Trait, TraitBand> | null;
  settings: StyleSettings;
  /** Skills rated 4 or 5: the project builds on these. Sorted by id. */
  strongSkillIds: string[];
  archetype: string | null;
};

export function traitBand(sum: number): TraitBand {
  if (sum <= 9) return "low";
  if (sum >= 15) return "high";
  return "mid";
}

const pick = <T extends string>(band: TraitBand | undefined, low: T, high: T): T | "neutral" =>
  band === "low" ? low : band === "high" ? high : "neutral";

export function styleProfile(
  bigFive: TraitScores | null,
  ratings: Readonly<Record<string, number | null | undefined>>,
): StyleProfile {
  const validScores = bigFive && TRAITS.every(trait => Number.isInteger(bigFive[trait]) && bigFive[trait] >= 4 && bigFive[trait] <= 20) ? bigFive : null;
  const bands = validScores
    ? (Object.fromEntries(TRAITS.map((trait) => [trait, traitBand(validScores[trait])])) as Record<Trait, TraitBand>)
    : null;
  return {
    version: STYLE_PROFILE_VERSION,
    bands,
    settings: {
      spec: pick(bands?.openness, "clear_spec", "open_ended"),
      plan: pick(bands?.conscientiousness, "short_sprints", "detailed_plan"),
      share: pick(bands?.extraversion, "solo_writeup", "demo_presentation"),
      framing: pick(bands?.agreeableness, "benchmark", "helping_people"),
      pacing: pick(bands?.neuroticism, "bigger_chunks", "more_checkpoints"),
    },
    strongSkillIds: Object.entries(ratings)
      .filter(([, rating]) => typeof rating === "number" && Number.isInteger(rating) && rating >= 4 && rating <= 5)
      .map(([skillId]) => skillId)
      .sort(),
    archetype: validScores ? archetypeFor(validScores).name : null,
  };
}

/** Short tags for advisors and the project card (read.ts ProjectSummary.styleTags). Neutral settings add none. */
export function styleTags(profile: StyleProfile): string[] {
  const { spec, plan, share, framing, pacing } = profile.settings;
  return [spec, plan, share, framing, pacing].filter((value) => value !== "neutral").map((value) => value.replaceAll("_", "-"));
}

const INSTRUCTIONS: Record<Exclude<StyleSettings[keyof StyleSettings], "neutral">, string> = {
  clear_spec: "Give a clearly specified project with a reference design to follow.",
  open_ended: "Keep the project open-ended and include a 'choose your own twist' step.",
  short_sprints: "Use short sprints with a visible win every week and light documentation.",
  detailed_plan: "Give a detailed plan and make documentation part of the deliverable.",
  solo_writeup: "Make it a solo build that ends with a written write-up.",
  demo_presentation: "Include a demo, a short presentation, or an interview with a working engineer.",
  benchmark: "Frame it around a benchmark: hit a measurable target or optimize something.",
  helping_people: "Frame it around helping a real person or group.",
  bigger_chunks: "Use bigger chunks of work and offer a stretch goal from week 1.",
  more_checkpoints: "Use more checkpoints, a small first week, and an 'if you're stuck' fallback for each week.",
};

/**
 * One line per non-neutral setting, for the project prompt (Z5). The prompt also says these
 * decide shape, framing and pacing only; difficulty comes from the ratings.
 */
export function styleInstructions(profile: StyleProfile): string[] {
  const { spec, plan, share, framing, pacing } = profile.settings;
  return [spec, plan, share, framing, pacing].flatMap((value) => (value === "neutral" ? [] : [INSTRUCTIONS[value]]));
}
