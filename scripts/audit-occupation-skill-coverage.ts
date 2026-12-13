/** Read-only audit of the existing O*NET catalog; never changes ratings or catalog output. */
import { createHash } from "node:crypto";
import { readFileSync, writeFileSync } from "node:fs";
import path from "node:path";
import { csvRecords } from "../src/features/atlas/onet-import";
import { buildOccupationSkills } from "../src/features/action/occupation-skills-import";
import { auditSourceRows, compareAuditCandidates, type AuditPair } from "../src/features/action/catalog-audit";
import { OCCUPATION_SKILLS } from "../src/content/occupation-skills";

const [sourceDir, reportPath] = process.argv.slice(2);
if (!sourceDir || !reportPath) throw new Error("Usage: tsx scripts/audit-occupation-skill-coverage.ts <31.0 CSV directory> <report.md>");
const names = ["essential_skills.csv", "transferable_skills.csv", "knowledge.csv", "content_model_reference.csv", "occupation_data.csv"];
const inputs = names.map(name => readFileSync(path.join(sourceDir, name), "utf8"));
const titles = new Map([...csvRecords(inputs[4], ["O*NET-SOC Code", "Title"])].map(row => [row["O*NET-SOC Code"], row.Title]));
const codes = Object.keys(OCCUPATION_SKILLS).map(id => id.replace("occ:onet:", ""));
const built = buildOccupationSkills(codes, { essentialSkills: inputs[0], transferableSkills: inputs[1], knowledge: inputs[2], contentModel: inputs[3] });
const lists = built.lists;
const lines = ["# O*NET 31.0：13 个职业覆盖缺口审计", "", "审计日期：2026-12-10。仅审计，不修改目录、阈值或目标等级。源记录编号为 CSV 数据记录序号（不含表头；不是物理行号）。", "",
"规则保持：IM ≥ 3.5、有效且未 suppressed 的 LV、LV 不为 Not Relevant；每职业最多 15 项。Technology Skills 无 IM/LV，不能补造等级。", "",
"## 来源与复现", "", "官方版本入口：https://www.onetcenter.org/database.html；下载路径固定为 https://www.onetcenter.org/dl_files/database/db_31_0_csv/<文件名>。", "",
"| 文件 | 字节 | SHA-256 |", "| --- | ---: | --- |"];
for (const name of names) {
 const bytes = readFileSync(path.join(sourceDir, name));
 lines.push("| " + name + " | " + bytes.length + " | " + createHash("sha256").update(bytes).digest("hex") + " |");
}
lines.push("", "复现：\`npx tsx scripts/audit-occupation-skill-coverage.ts <31.0源目录> <新报告路径>\`。比较结果应完全一致。", "",
"## 分类与处理建议", "",
"10 个职业属于阈值短表：源数据存在，解析器没有漏掉达标项。建议保留 3.5 规则并由 Ziang/Peter 签核 3–7 项的职业例外；不自动降低阈值。下表低于阈值的候选仅供比较，未经批准不能进入目录。", "",
"3 个职业在这三个官方 IM/LV 文件中无记录。O*NET OnLine 将其列为资料尚未完整的职业。保留空技能列表及 skills_not_ready；继续提供既有非 AI Action 路径。不得借用相邻职业或臆造技能。", "");
type Pair = AuditPair;
const all = new Map<string, Map<string, Pair>>();
const rawCounts = new Map<string, number>();
inputs.slice(0, 3).forEach((input, file) => {
 let record = 0;
 for (const row of auditSourceRows(input)) {
  record++;
  const code = row["O*NET-SOC Code"], scale = row["Scale ID"];
  if (!codes.includes(code) || !["IM", "LV"].includes(scale)) continue;
  rawCounts.set(code, (rawCounts.get(code) ?? 0) + 1);
  if (row["Recommend Suppress"] === "Y" || scale === "LV" && row["Not Relevant"] === "Y") continue;
  const number = Number(row["Data Value"]);
  if (!row["Data Value"].trim() || !Number.isFinite(number) || number < (scale === "IM" ? 1 : 0) || number > (scale === "IM" ? 5 : 7)) continue;
  const items = all.get(code) ?? new Map<string, Pair>();
  const item = items.get(row["Element ID"]) ?? { name: row["Element Name"] };
  if (scale === "IM") { item.im = number; item.imRef = names[file] + "#" + record; }
  else { item.lv = number; item.lvRef = names[file] + "#" + record; }
  items.set(row["Element ID"], item); all.set(code, items);
 }
});
let gaps = 0;
for (const list of lists) {
 const existing = OCCUPATION_SKILLS["occ:onet:" + list.onetCode];
 if (list.skills.length !== existing.length || list.skills.some(skill => !existing.some(old => old.skillId === skill.id && old.importance === skill.importance && old.targetLevel === skill.targetLevel))) throw new Error("Catalog/source mismatch: " + list.onetCode);
 if (existing.length >= 8) continue;
 gaps++;
 const candidates = [...(all.get(list.onetCode) ?? new Map<string, Pair>())]
  .filter(([, item]) => item.im !== undefined && item.lv !== undefined && item.im < 3.5)
  .sort(compareAuditCandidates)
  .slice(0, 8 - existing.length);
 lines.push("### " + list.onetCode + " " + titles.get(list.onetCode) + " — " + existing.length + " 项", "",
  "分类：" + (rawCounts.get(list.onetCode) ? "阈值短表；IM/LV 原始记录 " + rawCounts.get(list.onetCode) + " 条。建议签核短表例外。" : "源数据缺失；IM/LV 原始记录 0 条。阻止技能项目生成，等待官方资料或另经双方批准的来源。"), "",
  "官网：https://www.onetonline.org/link/summary/" + list.onetCode, "");
 if (candidates.length) {
  lines.push("| 未达阈值的真实候选 | Element ID | IM / LV | IM 源记录 | LV 源记录 |", "| --- | --- | --- | --- | --- |");
  for (const [id,item] of candidates) lines.push("| " + item.name + " | " + id + " | " + item.im + " / " + item.lv + " | " + item.imRef + " | " + item.lvRef + " |");
  lines.push("", "补到 8 项至少需把该职业 IM 门槛降至 " + candidates.at(-1)![1].im + "。这会改变既定筛选规则，当前不采用。", "");
 }
}
if (gaps !== 13) throw new Error("Unexpected coverage gap count: " + gaps);
lines.push("## 人工决定", "", "- Ziang：逐职业确认上述例外、技能名称和 LV→目标等级映射，签核 claude/SKILLS_REVIEW.md。", "- Peter + Ziang：若改变 8 项最低数量或 3.5 门槛，先批准契约变更；生成物大于 400 行须单独批准发布例外。", "- 无原始技能数据的三个职业必须保留阻塞，直至来源与映射获批准；本报告不构成该批准。", "");
writeFileSync(reportPath, lines.join("\n"), "utf8");
console.log("Verified source/catalog equality; classified " + gaps + " gaps.");
