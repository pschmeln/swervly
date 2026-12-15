/** OFFLINE only. Usage: npx tsx scripts/prepare-z2-migration.ts <verified-evidence.json> <new-plan.sql>
 * Never connects or executes SQL. Peter reviews the output and separately authorizes execution
 * using psql -X -v ON_ERROR_STOP=1 -f <new-plan.sql> on the approved direct connection.
 */
import { readFileSync,writeFileSync } from "node:fs";
import { createHash } from "node:crypto";
import { makeMigrationPlan } from "./lib/z2-migration-plan";
const [evidencePath,output]=process.argv.slice(2);
if(!evidencePath || !output || process.argv.length!==4) throw new Error('Expected verified evidence JSON and fresh output SQL path.');
const journal=JSON.parse(readFileSync('drizzle/meta/_journal.json','utf8')) as {entries:{idx:number;tag:string;when:number}[]};
const baseline=journal.entries.filter(e=>e.idx<16).map(e=>({when:e.when,hash:createHash('sha256').update(readFileSync(`drizzle/${e.tag}.sql`,'utf8').replace(/\r\n/g,'\n')).digest('hex')}));
const plan=makeMigrationPlan(JSON.parse(readFileSync(evidencePath,'utf8')),{sql:readFileSync('drizzle/0016_skills_projects_feedback.sql','utf8'),baseline});
writeFileSync(output,plan,{encoding:'utf8',flag:'wx'});
