/**
 * Pure functions that turn O*NET database CSV files into the per-occupation skill lists the
 * Action flow rates and plans from (plan Z1). No I/O here; scripts/build-occupation-skills.ts
 * reads the files and writes src/content/occupation-skills.ts and claude/SKILLS_REVIEW.md.
 *
 * Swervly's choices, all fixed here so a re-run on the same files gives the same output:
 * - Items come from the O*NET Skills files (essential + transferable) and the Knowledge file.
 *   Technology Skills have no Importance or Level scales, so they can't get a target level and
 *   are left out (the review doc says so).
 * - An item is kept when O*NET's Importance (IM, 1–5) for the occupation is at least 3.5, its
 *   rating isn't suppressed, and it has a usable Level (LV) that isn't marked Not Relevant.
 * - Each occupation keeps at most 15 items: highest Importance first, then highest Level, then UTF-16 name and id.
 * - importance is the IM value rounded to a whole number (1–5).
 * - targetLevel converts O*NET's 0–7 Level: 0–1.4 → 1, 1.5–2.9 → 2, 3–4.4 → 3, 4.5–5.9 → 4, 6+ → 5.
 * - Names and descriptions preserve O*NET text with field-boundary whitespace trimmed; the founder review may clean them by hand afterwards.
 */
import { parseCsv } from "@/features/atlas/onet-import";

export const MIN_IMPORTANCE = 3.5;
export const MAX_SKILLS_PER_OCCUPATION = 15;
export const MIN_SKILLS_PER_OCCUPATION = 8;

const CODE = "O*NET-SOC Code";

export type OccupationSkillFiles = {
  /** essential_skills.csv */
  essentialSkills: string;
  /** transferable_skills.csv */
  transferableSkills: string;
  /** knowledge.csv */
  knowledge: string;
  /** content_model_reference.csv, for one-line descriptions. Optional. */
  contentModel?: string;
};

export type ImportedSkill = {
  /** Stable id: "onet:" + the O*NET Element ID, e.g. "onet:2.C.3.a". */
  id: string;
  name: string;
  family: string;
  description: string;
  /** 1–5, O*NET Importance rounded. */
  importance: number;
  /** 1–5, from O*NET Level (0–7). */
  targetLevel: number;
  kind: "skill" | "knowledge";
  /** The unrounded O*NET values, kept for the review doc only. */
  onetImportance: number;
  onetLevel: number;
};

export type OccupationSkillList = { onetCode: string; skills: ImportedSkill[] };

/** Plain-language family for an O*NET Element ID. Falls back to the source file. */
const FAMILY_BY_PREFIX: readonly [string, string][] = [
  ["2.A.1", "Reading, writing and math"],
  ["2.A.2", "Thinking and learning"],
  ["2.B.1", "Working with people"],
  ["2.B.2", "Problem solving"],
  ["2.B.3", "Technical skills"],
  ["2.B.4", "Systems thinking"],
  ["2.B.5", "Managing resources"],
  ["2.C.10", "Transportation"],
  ["2.C.1", "Business"],
  ["2.C.2", "Manufacturing and production"],
  ["2.C.3", "Engineering and technology"],
  ["2.C.4", "Math and science"],
  ["2.C.5", "Health"],
  ["2.C.6", "Education and training"],
  ["2.C.7", "Arts and humanities"],
  ["2.C.8", "Law and public safety"],
  ["2.C.9", "Communications"],
];

export function familyFor(elementId: string, kind: "skill" | "knowledge"): string {
  // Longest prefix first, matched on whole dotted parts so "2.C.1" never matches "2.C.10".
  const match = [...FAMILY_BY_PREFIX]
    .sort((left, right) => right[0].length - left[0].length)
    .find(([prefix]) => elementId === prefix || elementId.startsWith(`${prefix}.`));
  return match ? match[1] : kind === "skill" ? "Other skills" : "Other knowledge";
}

/** O*NET Level (0–7) → Swervly target level (1–5). */
export function targetLevelFromOnet(level: number): number {
  if (level < 1.5) return 1;
  if (level < 3) return 2;
  if (level < 4.5) return 3;
  if (level < 6) return 4;
  return 5;
}

type Rating = { name: string; im?: number; lv?: number; kind: "skill" | "knowledge" };

// Fixed UTF-16 code-unit order, independent of host locale or ICU version.
const compare = (a: string, b: string) => a < b ? -1 : a > b ? 1 : 0;
type Metadata = { name?: string; kind?: "skill" | "knowledge"; description?: string };

function metadata(into: Map<string, Metadata>, id: string, incoming: Metadata) {
  if (!id) throw new Error("Blank O*NET Element ID");
  const previous = into.get(id) ?? {};
  for (const key of ["name", "kind", "description"] as const) {
    if (incoming[key] !== undefined && previous[key] !== undefined && incoming[key] !== previous[key]) {
      throw new Error(`Conflicting O*NET ${key}: ${id}`);
    }
  }
  into.set(id, { ...previous, ...incoming });
}

/** Strict CSV structure around the shared parser; trim boundaries, never normalize source text. */
function records(text: string, required: string[]): Record<string, string>[] {
  const input = text.replace(/^\uFEFF/, "");
  let state: "start" | "plain" | "quoted" | "closed" = "start";
  for (let i = 0; i < input.length; i++) {
    const char = input[i];
    if (state === "quoted") {
      if (char === '"') {
        if (input[i + 1] === '"') i++;
        else state = "closed";
      }
    } else if (char === "," || char === "\n" || char === "\r") state = "start";
    else if (char === '"' && state === "start") state = "quoted";
    else if (char === '"' || state === "closed") throw new Error("Malformed O*NET CSV quoting");
    else state = "plain";
  }
  if (state === "quoted") throw new Error("Malformed O*NET CSV: unterminated quote");
  const [rawHeader, ...body] = parseCsv(input);
  if (!rawHeader) throw new Error("Empty O*NET CSV");
  const header = rawHeader.map(value => value.trim());
  if (new Set(header).size !== header.length) throw new Error("Duplicate O*NET CSV column");
  for (const column of required) if (!header.includes(column)) throw new Error(`Missing O*NET column: ${column}`);
  return body.map(cells => {
    if (cells.length !== header.length) throw new Error("Malformed O*NET CSV row width");
    return Object.fromEntries(header.map((key, i) => [key, cells[i].trim()]));
  });
}

function collect(text: string, kind: "skill" | "knowledge", wanted: ReadonlySet<string>, into: Map<string, Map<string, Rating>>, shared: Map<string, Metadata>) {
  for (const record of records(text, [CODE, "Element ID", "Element Name", "Scale ID", "Data Value", "Recommend Suppress", "Not Relevant"])) {
    const code = record[CODE];
    const id = record["Element ID"];
    const name = record["Element Name"];
    if (!name) throw new Error("Blank O*NET Element Name");
    // Check metadata even for unselected/suppressed rows: one id has one meaning globally.
    metadata(shared, id, { name, kind });
    if (!wanted.has(code)) continue;
    const scale = record["Scale ID"];
    if (scale !== "IM" && scale !== "LV") continue;
    if (record["Recommend Suppress"] === "Y") continue;
    if (scale === "LV" && record["Not Relevant"] === "Y") continue;
    const value = Number(record["Data Value"]);
    if (!record["Data Value"].trim() || !Number.isFinite(value) || value < (scale === "IM" ? 1 : 0) || value > (scale === "IM" ? 5 : 7)) continue;
    const byElement = into.get(code) ?? new Map<string, Rating>();
    const rating = byElement.get(id) ?? { name: record["Element Name"].trim(), kind };
    const previous = scale === "IM" ? rating.im : rating.lv;
    if (previous !== undefined && previous !== value) throw new Error(`Conflicting O*NET rating: ${code} / ${id} / ${scale}`);
    if (scale === "IM") rating.im = value;
    else rating.lv = value;
    byElement.set(id, rating);
    into.set(code, byElement);
  }
}

function descriptions(text: string | undefined, shared: Map<string, Metadata>): Map<string, string> {
  const result = new Map<string, string>();
  if (text === undefined) return result;
  for (const record of records(text, ["Element ID", "Element Name", "Description"])) {
    if (!record["Element Name"]) throw new Error("Blank O*NET Element Name");
    metadata(shared, record["Element ID"], { name: record["Element Name"], description: record.Description });
    result.set(record["Element ID"], record.Description);
  }
  return result;
}

export function buildOccupationSkills(
  codes: readonly string[],
  files: OccupationSkillFiles,
): { lists: OccupationSkillList[]; tooFew: { onetCode: string; count: number }[] } {
  const wanted = new Set(codes.map(code => code.trim()));
  const ratings = new Map<string, Map<string, Rating>>();
  const shared = new Map<string, Metadata>();
  collect(files.essentialSkills, "skill", wanted, ratings, shared);
  collect(files.transferableSkills, "skill", wanted, ratings, shared);
  collect(files.knowledge, "knowledge", wanted, ratings, shared);
  const describe = descriptions(files.contentModel, shared);

  const lists: OccupationSkillList[] = [];
  const tooFew: { onetCode: string; count: number }[] = [];
  for (const code of [...wanted].sort()) {
    const skills = [...(ratings.get(code) ?? new Map<string, Rating>()).entries()]
      .flatMap(([elementId, rating]): ImportedSkill[] => {
        if (rating.im === undefined || rating.lv === undefined || rating.im < MIN_IMPORTANCE) return [];
        return [
          {
            id: `onet:${elementId}`,
            name: rating.name,
            family: familyFor(elementId, rating.kind),
            description: describe.get(elementId) ?? "",
            importance: Math.min(5, Math.max(1, Math.round(rating.im))),
            targetLevel: targetLevelFromOnet(rating.lv),
            kind: rating.kind,
            onetImportance: rating.im,
            onetLevel: rating.lv,
          },
        ];
      })
      .sort(
        (left, right) =>
          right.onetImportance - left.onetImportance || right.onetLevel - left.onetLevel || compare(left.name, right.name) || compare(left.id, right.id),
      )
      .slice(0, MAX_SKILLS_PER_OCCUPATION);
    if (skills.length < MIN_SKILLS_PER_OCCUPATION) tooFew.push({ onetCode: code, count: skills.length });
    lists.push({ onetCode: code, skills });
  }
  return { lists, tooFew };
}

const json = (value: unknown) => JSON.stringify(value);

/**
 * The generated module: one skill record per id (shared across occupations) and, per occupation
 * id ("occ:onet:<code>"), its skills with importance and target level. Stable output.
 */
export function renderOccupationSkillsModule(lists: readonly OccupationSkillList[], release: string): string {
  const skills = new Map<string, ImportedSkill>();
  const shared = new Map<string, Metadata>();
  for (const list of lists) for (const skill of list.skills) {
    metadata(shared, skill.id, { name: skill.name, kind: skill.kind, description: skill.description });
    skills.set(skill.id, skill);
  }
  const skillBody = [...skills.values()]
    .sort((left, right) => compare(left.id, right.id))
    .map((skill) => `  ${json(skill.id)}: { name: ${json(skill.name)}, family: ${json(skill.family)}, description: ${json(skill.description)} },`)
    .join("\n");
  const occupationBody = lists
    .map(
      (list) =>
        `  ${json(`occ:onet:${list.onetCode}`)}: [\n` +
        list.skills.map((skill) => `    { skillId: ${json(skill.id)}, importance: ${skill.importance}, targetLevel: ${skill.targetLevel} },`).join("\n") +
        (list.skills.length > 0 ? "\n" : "") +
        `  ],`,
    )
    .join("\n");
  return `// GENERATED by scripts/build-occupation-skills.ts from the O*NET ${release} Database (CSV). Do not edit by hand:
// fix names or target levels in claude/SKILLS_REVIEW.md and the script, then re-run.
// Items: O*NET Skills and Knowledge with Importance >= ${MIN_IMPORTANCE} of 5 for the occupation, at most
// ${MAX_SKILLS_PER_OCCUPATION} per occupation. importance = O*NET Importance rounded; targetLevel = O*NET Level (0–7) mapped to 1–5.

export const OCCUPATION_SKILLS_RELEASE: string | null = ${json(release)};

export type SkillRecord = { name: string; family: string; description: string };
export type OccupationSkill = { skillId: string; importance: number; targetLevel: number };

export const SKILLS: Readonly<Record<string, SkillRecord>> = {
${skillBody}
};

export const OCCUPATION_SKILLS: Readonly<Record<string, readonly OccupationSkill[]>> = {
${occupationBody}
};
`;
}

/** claude/SKILLS_REVIEW.md: one table per occupation for the founder sign-off. */
export function renderSkillsReview(
  lists: readonly OccupationSkillList[],
  titles: ReadonlyMap<string, string>,
  tooFew: readonly { onetCode: string; count: number }[],
  release: string,
): string {
  const shared = new Map<string, Metadata>();
  for (const list of lists) for (const skill of list.skills) {
    metadata(shared, skill.id, { name: skill.name, kind: skill.kind, description: skill.description });
  }
  const lines = [
    "# Skills review (plan Z1)",
    "",
    `Generated by \`scripts/build-occupation-skills.ts\` from the O*NET ${release} Database. Ziang cleans names, fixes odd target levels and signs off at the bottom. Peter may spot-check; it doesn't block.`,
    "",
    `- Kept: O*NET Skills and Knowledge with Importance ≥ ${MIN_IMPORTANCE} of 5 for that occupation, at most ${MAX_SKILLS_PER_OCCUPATION}, highest Importance first.`,
    "- Target level: O*NET Level (0–7) → 0–1.4 = 1, 1.5–2.9 = 2, 3–4.4 = 3, 4.5–5.9 = 4, 6+ = 5.",
    "- Left out: Technology Skills (O*NET gives them no Importance or Level), suppressed ratings, and Levels marked Not Relevant.",
    "",
    `Occupations: ${lists.length}. Below ${MIN_SKILLS_PER_OCCUPATION} items: ${tooFew.length === 0 ? "none" : tooFew.map((item) => `${titles.get(item.onetCode) ?? item.onetCode} (${item.count})`).join(", ")}.`,
    "",
  ];
  for (const list of lists) {
    lines.push(`## ${titles.get(list.onetCode) ?? list.onetCode} (${list.onetCode})`, "");
    if (list.skills.length === 0) {
      lines.push("_No items passed the filter._", "");
      continue;
    }
    lines.push("| Skill | Family | Importance (O*NET) | Target level (O*NET Level) | OK? |", "| --- | --- | --- | --- | --- |");
    for (const skill of list.skills) {
      lines.push(
        `| ${skill.name} | ${skill.family} | ${skill.importance} (${skill.onetImportance.toFixed(2)}) | ${skill.targetLevel} (${skill.onetLevel.toFixed(2)}) | |`,
      );
    }
    lines.push("");
  }
  lines.push("---", "", "Signed off by: ________  Date: ________", "");
  return lines.join("\n");
}
