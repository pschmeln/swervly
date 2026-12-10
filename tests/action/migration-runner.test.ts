import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { describe,expect,it } from "vitest";
import { makeMigrationPlan,MIGRATION_HASH,type MigrationEvidence } from "../../scripts/lib/z2-migration-plan";
const journal=JSON.parse(readFileSync('drizzle/meta/_journal.json','utf8')) as {entries:{idx:number;tag:string;when:number}[]};
const baseline=journal.entries.filter(e=>e.idx<16).map(e=>({when:e.when,hash:createHash('sha256').update(readFileSync(`drizzle/${e.tag}.sql`,'utf8').replace(/\r\n/g,'\n')).digest('hex')}));
const sql=readFileSync('drizzle/0016_skills_projects_feedback.sql','utf8').replace(/\r\n/g,'\n');
const evidence:MigrationEvidence={mode:'synthetic-local',targetLabel:'local-only',database:'z2_r2_runner',beforeSchemaSha256:'a'.repeat(64),afterSchemaSha256:'b'.repeat(64),history:baseline.map(r=>({created_at:r.when,hash:r.hash}))};
describe('offline reviewed migration plan',()=>{
 it('binds exact LF bytes, target, real ledger checks, timeout and coordinated lock before DDL',()=>{
  const plan=makeMigrationPlan(evidence,{sql,baseline});
  expect(plan).toContain(MIGRATION_HASH); expect(plan.startsWith('\\set ON_ERROR_STOP on')).toBe(true);
  expect(plan.indexOf('lock_timeout')).toBeLessThan(plan.indexOf('pg_advisory_xact_lock'));
  expect(plan.indexOf('Migration history mismatch')).toBeLessThan(plan.indexOf('EXECUTE'));
  expect(plan).toContain('statement_timeout'); expect(plan).toContain('Unknown migration ledger shape');
  expect(plan.lastIndexOf('COMMIT;')).toBeGreaterThan(plan.indexOf('INSERT INTO drizzle.__drizzle_migrations'));
 });
 it('rejects changed SQL/newlines, wrong 0015 hash, missing/duplicate history and unknown evidence',()=>{
  expect(()=>makeMigrationPlan(evidence,{sql:sql.replaceAll('\n','\r\n'),baseline})).toThrow('LF');
  expect(()=>makeMigrationPlan({...evidence,history:[]},{sql,baseline})).toThrow('history');
  expect(()=>makeMigrationPlan({...evidence,history:evidence.history.map((r,i)=>i===15?{...r,hash:'f'.repeat(64)}:r)},{sql,baseline})).toThrow('0015');
  expect(()=>makeMigrationPlan({...evidence,connectionString:'not accepted'},{sql,baseline})).toThrow();
  expect(()=>makeMigrationPlan({...evidence,database:'production'},{sql,baseline})).toThrow('Synthetic');
 });
});
