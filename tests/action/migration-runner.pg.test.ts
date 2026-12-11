/** Only the owned network-none local PG18 container; never DATABASE_URL or Neon. */
import { execFileSync,spawn } from "node:child_process";
import { createHash } from "node:crypto";
import { readFileSync,writeFileSync } from "node:fs";
import { beforeAll,beforeEach,describe,expect,it } from "vitest";
import { makeMigrationPlan,SCHEMA_FINGERPRINT_SQL,MIGRATION_HASH,type MigrationEvidence } from "../../scripts/lib/z2-migration-plan";
const container='swervly-ziang-z2-pg18', database='z2_r2_runner';
function sql(input:string,db=database):string {
 if(process.env.ZIANG_Z2_PG_CONTAINER!==container) throw new Error('Explicit local container required');
 const info=JSON.parse(execFileSync('docker',['inspect',container],{encoding:'utf8'}))[0];
 if(info.Config.Labels['codex.task']!=='ziang-z2-0016' || info.Config.Labels['codex.review']!=='z2-hydrogen-r2' || info.HostConfig.NetworkMode!=='none' || Object.keys(info.HostConfig.PortBindings??{}).length) throw new Error('Unsafe local target');
 return execFileSync('docker',['exec','-i',container,'psql','-X','-qAt','-v','ON_ERROR_STOP=1','-U','postgres','-d',db],{input,encoding:'utf8',stdio:['pipe','pipe','pipe']}).trim();
}
const journal=JSON.parse(readFileSync('drizzle/meta/_journal.json','utf8')) as {entries:{idx:number;tag:string;when:number}[]};
const entries=journal.entries.filter(e=>e.idx<16);
const baseline=entries.map(e=>({when:e.when,hash:createHash('sha256').update(readFileSync(`drizzle/${e.tag}.sql`,'utf8').replace(/\r\n/g,'\n')).digest('hex')}));
const migration=readFileSync('drizzle/0016_skills_projects_feedback.sql','utf8').replace(/\r\n/g,'\n');
const suite=process.env.ZIANG_Z2_PG_CONTAINER?describe:describe.skip;
suite('actual local PG18 prepared migration runner',{timeout:60000},()=>{
 let evidence:MigrationEvidence;
 const plan=()=>makeMigrationPlan(evidence,{sql:migration,baseline});
 beforeAll(()=>{if(sql("SELECT count(*) FROM pg_database WHERE datname='z2_r2_runner'",'postgres')!=='1') sql(`CREATE DATABASE ${database};`,'postgres');},60000);
 beforeEach(()=>{
  sql("DROP SCHEMA public CASCADE; DROP SCHEMA IF EXISTS drizzle CASCADE; CREATE SCHEMA public; CREATE EXTENSION IF NOT EXISTS vector;");
  const ddl=entries.map(e=>readFileSync(`drizzle/${e.tag}.sql`,'utf8')).join('\n');
  sql('BEGIN;'+ddl+`CREATE SCHEMA drizzle; CREATE TABLE drizzle.__drizzle_migrations(id serial PRIMARY KEY,hash text NOT NULL,created_at bigint);`+baseline.map(r=>`INSERT INTO drizzle.__drizzle_migrations(hash,created_at) VALUES('${r.hash}',${r.when});`).join('\n')+'COMMIT;');
  const before=sql(SCHEMA_FINGERPRINT_SQL);
  const after=sql('BEGIN;'+migration+';'+SCHEMA_FINGERPRINT_SQL+';ROLLBACK;');
  evidence={coordination:'owner-serialized',mode:'synthetic-local',targetLabel:'owned-local-container',database,beforeSchemaSha256:before,afterSchemaSha256:after,history:baseline.map(r=>({created_at:r.when,hash:r.hash}))};
  if(process.env.Z2_R2_EVIDENCE_OUT) writeFileSync(process.env.Z2_R2_EVIDENCE_OUT,JSON.stringify(evidence,null,2));
 },60000);
 it('accepts actual historical 0014 hash mismatch without changing any historical record',()=>{
  const stored='5766ba7e473d77b4ffa45ea43d00a63f12c967df6aa6457508fd2fd140a338dc';
  sql(`UPDATE drizzle.__drizzle_migrations SET hash='${stored}' WHERE created_at=${baseline[14].when}`);
  const before=sql('SELECT json_agg(t ORDER BY id) FROM drizzle.__drizzle_migrations t');
  sql(plan());
  expect(sql('SELECT json_agg(t ORDER BY id) FROM (SELECT * FROM drizzle.__drizzle_migrations WHERE created_at<1796300001000) t')).toBe(before);
 });
 it('rejects missing and insertion-order-reordered timestamps before DDL',()=>{
  sql(`UPDATE drizzle.__drizzle_migrations SET created_at=CASE WHEN id=1 THEN ${baseline[1].when} WHEN id=2 THEN ${baseline[0].when} ELSE created_at END`);
  expect(()=>sql(plan())).toThrow(/Migration history mismatch/);
  expect(sql("SELECT to_regclass('public.action_skills') IS NULL")).toBe('t');
  sql('DELETE FROM drizzle.__drizzle_migrations WHERE id=1');
  expect(()=>sql(plan())).toThrow(/Migration history mismatch/);
 });
 it('applies DDL and ledger together; exact replay is a verified no-op',()=>{
  sql(plan());const fingerprint=sql(SCHEMA_FINGERPRINT_SQL);
  expect(fingerprint).toBe(evidence.afterSchemaSha256);
  expect(sql('SELECT hash FROM drizzle.__drizzle_migrations WHERE created_at=1796300001000')).toBe(MIGRATION_HASH);
  sql(plan());expect(sql(SCHEMA_FINGERPRINT_SQL)).toBe(fingerprint);
  expect(sql('SELECT count(*) FROM drizzle.__drizzle_migrations WHERE created_at=1796300001000')).toBe('1');
 });
 it('rolls back DDL AND ledger when a failure occurs after ledger insertion',()=>{
  expect(()=>sql(plan().replace('-- Z2_TEST_FAILURE_POINT','PERFORM 1/0; -- Z2_TEST_FAILURE_POINT'))).toThrow(/division by zero/);
  expect(sql(SCHEMA_FINGERPRINT_SQL)).toBe(evidence.beforeSchemaSha256);
  expect(sql('SELECT count(*) FROM drizzle.__drizzle_migrations WHERE created_at=1796300001000')).toBe('0');
 });
 it('rejects mismatched/duplicate ledger and partial baseline schema without stamping over drift',()=>{
  sql("UPDATE drizzle.__drizzle_migrations SET hash=repeat('f',64) WHERE created_at=1796300000000");
  expect(()=>sql(plan())).toThrow(/Migration history mismatch/);
  sql(`UPDATE drizzle.__drizzle_migrations SET hash='${baseline.at(-1)!.hash}' WHERE created_at=1796300000000; CREATE TABLE action_skills(id text);`);
  expect(()=>sql(plan())).toThrow(/Baseline schema mismatch/);
  expect(sql('SELECT count(*) FROM drizzle.__drizzle_migrations WHERE created_at=1796300001000')).toBe('0');
 });
 it('rejects duplicate ledger rows without executing DDL',()=>{
  sql("INSERT INTO drizzle.__drizzle_migrations(hash,created_at) SELECT hash,created_at FROM drizzle.__drizzle_migrations WHERE created_at=1796300000000;");
  expect(()=>sql(plan())).toThrow(/Migration history mismatch/);
  expect(sql("SELECT to_regclass('public.action_skills') IS NULL")).toBe('t');
 });
 it('statement timeout rolls back the entire plan rather than leaving a ledger row',()=>{
  const delayed=plan().replace("statement_timeout='60s'","statement_timeout='200ms'").replace('-- Z2_TEST_FAILURE_POINT','PERFORM pg_sleep(1); -- Z2_TEST_FAILURE_POINT');
  expect(()=>sql(delayed)).toThrow(/statement timeout/);
  expect(sql(SCHEMA_FINGERPRINT_SQL)).toBe(evidence.beforeSchemaSha256);
  expect(sql('SELECT count(*) FROM drizzle.__drizzle_migrations WHERE created_at=1796300001000')).toBe('0');
 });
 it('refuses an applied ledger whose schema/hash is inconsistent',()=>{
  sql(plan());sql("UPDATE drizzle.__drizzle_migrations SET hash=repeat('f',64) WHERE created_at=1796300001000");
  expect(()=>sql(plan())).toThrow(/Migration history mismatch/);
  sql(`UPDATE drizzle.__drizzle_migrations SET hash='${MIGRATION_HASH}' WHERE created_at=1796300001000; ALTER TABLE action_skills DROP COLUMN description;`);
  expect(()=>sql(plan())).toThrow(/Applied ledger\/schema disagree/);
 });
 it('rejects an unknown actual ledger shape before DDL',()=>{
  sql('ALTER TABLE drizzle.__drizzle_migrations ADD COLUMN unexpected text;');
  expect(()=>sql(plan())).toThrow(/Unknown migration ledger shape/);
  expect(sql("SELECT to_regclass('public.action_skills') IS NULL")).toBe('t');
 });
 it('times out competing migration lock acquisition and leaves baseline unchanged',async()=>{
  // Session one signals only after owning the exact shared advisory lock.
  const child=spawn('docker',['exec','-i',container,'psql','-X','-qAt','-v','ON_ERROR_STOP=1','-U','postgres','-d',database],{stdio:['pipe','pipe','pipe']});
  try {
   const acquired=new Promise<void>((resolve,reject)=>{
    let seen='';child.stdout.on('data',chunk=>{seen+=chunk.toString();if(seen.includes('LOCKED'))resolve();});
    child.on('error',reject);child.on('exit',()=>reject(new Error('Lock session exited before confirmation')));
   });
   child.stdin.write("BEGIN;SELECT pg_advisory_xact_lock(hashtextextended('swervly:database-migrations',0));SELECT 'LOCKED';\n");
   await acquired;
   expect(()=>sql(makeMigrationPlan({...evidence,coordination:'advisory-locked'},{sql:migration,baseline}))).toThrow(/lock timeout/);
   expect(sql(SCHEMA_FINGERPRINT_SQL)).toBe(evidence.beforeSchemaSha256);
  } finally {child.stdin.end('ROLLBACK;\n');await new Promise<void>(resolve=>child.on('exit',()=>resolve()));}
 });
});
