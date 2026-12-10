/**
 * Build the per-occupation skill lists for the Action flow (plan Z1).
 *
 * 1. Download the O*NET database (CSV) from https://www.onetcenter.org/database.html
 *    (the same release as src/content/atlas/onet-details.ts) and unzip it.
 * 2. Run:
 *      npx tsx scripts/build-occupation-skills.ts <folder with the CSVs> <release, e.g. 31.0>
 * 3. Review src/content/occupation-skills.ts and claude/SKILLS_REVIEW.md, then commit both.
 *
 * Covers every occupation students can see under the current audience (src/lib/audience.ts).
 * Reads only: essential_skills, transferable_skills, knowledge and content_model_reference (.csv); all four are required.
 * Writes the catalog, SKILLS_REVIEW.md and OCCUPATION_SKILLS_SOURCE.json. Nothing is sent anywhere.
 */
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { createHash } from "node:crypto";
import { ONET_RELEASE } from "../src/content/atlas/onet-details";
import path from "node:path";
import { ATLAS_DATA, audienceData } from "../src/features/atlas/graph";
import {
  buildOccupationSkills,
  renderOccupationSkillsModule,
  renderSkillsReview,
} from "../src/features/action/occupation-skills-import";

const [folder, release] = process.argv.slice(2);
if (!folder || !release || !/^\d+\.\d+$/.test(release)) {
  console.error("Usage: npx tsx scripts/build-occupation-skills.ts <csv folder> <release, e.g. 31.0>");
  process.exit(2);
}

if (release !== ONET_RELEASE) throw new Error(`Use O*NET ${ONET_RELEASE}, matching the existing Atlas release.`);
const sources: { file: string; sha256: string; bytes: number; url: string }[] = [];
const file = (name: string, required: boolean) => {
  const full = path.join(folder, name);
  if (!existsSync(full)) {
    if (required) {
      console.error(`Missing ${name} in ${folder}. Check that this is the O*NET database in CSV format.`);
      process.exit(1);
    }
    return undefined;
  }
  const bytes = readFileSync(full);
  sources.push({ file: name, bytes: bytes.length, sha256: createHash("sha256").update(bytes).digest("hex"),
    url: `https://www.onetcenter.org/dl_files/database/db_${release.replace(".", "_")}_csv/${name}` });
  return bytes.toString("utf8");
};

const occupations = audienceData(ATLAS_DATA).occupations.filter((item) => item.provenance === "onet");
const codes = occupations.map((item) => item.onetCode);
const titles = new Map(occupations.map((item) => [item.onetCode, item.title]));

const { lists, tooFew } = buildOccupationSkills(codes, {
  essentialSkills: file("essential_skills.csv", true)!,
  transferableSkills: file("transferable_skills.csv", true)!,
  knowledge: file("knowledge.csv", true)!,
  contentModel: file("content_model_reference.csv", true),
});

const contentPath = path.join(process.cwd(), "src/content/occupation-skills.ts");
writeFileSync(contentPath, renderOccupationSkillsModule(lists, release));
mkdirSync(path.join(process.cwd(), "claude"), { recursive: true });
const reviewPath = path.join(process.cwd(), "claude/SKILLS_REVIEW.md");
writeFileSync(reviewPath, renderSkillsReview(lists, titles, tooFew, release));
writeFileSync(path.join(process.cwd(), "claude/OCCUPATION_SKILLS_SOURCE.json"), JSON.stringify({
  release, license: "https://creativecommons.org/licenses/by/4.0/",
  attribution: "O*NET Database, USDOL/ETA. Swervly filters and maps source ratings; USDOL/ETA has not approved or endorsed these modifications.",
  sources, occupations: lists.length, belowMinimum: tooFew, founderSignoff: "pending",
  generatedSha256: createHash("sha256").update(readFileSync(contentPath)).digest("hex"),
}, null, 2) + "\n");

console.log(`Wrote ${lists.length} occupations from O*NET ${release} to ${path.relative(process.cwd(), contentPath)} and ${path.relative(process.cwd(), reviewPath)}.`);
if (tooFew.length > 0) {
  console.log(`${tooFew.length} occupation(s) have fewer than 8 items; see the top of the review doc.`);
}
