/** Offline SQL plan builder. No driver, connection string or network access. */
import { createHash } from "node:crypto";
import { z } from "zod";
export const MIGRATION_HASH="1f0197dcf3bac37a384afe2dfd7e2b190a75470f1c3691940c68f000ca2cb73a";
export const MIGRATION_WHEN=1796300001000;
const hash=z.string().regex(/^[a-f0-9]{64}$/);
const Evidence=z.object({
  mode:z.enum(["synthetic-local","peter-verified-neon"]),
  targetLabel:z.string().regex(/^[a-zA-Z0-9:/_-]+$/),
  database:z.string().regex(/^[a-zA-Z0-9_-]+$/),
  beforeSchemaSha256:hash,afterSchemaSha256:hash,
  history:z.array(z.object({hash,created_at:z.number().int().nonnegative()}).strict()),
}).strict();
export type MigrationEvidence=z.infer<typeof Evidence>;
export type MigrationFiles={sql:string; baseline:{when:number;hash:string}[]};
const literal=(value:string)=>"'"+value.replaceAll("'","''")+"'";
/** Metadata only: no student rows/free text. Same expression used before, after and on retry. */
export const SCHEMA_FINGERPRINT_SQL=`SELECT encode(sha256(convert_to(jsonb_build_object(
 'columns',(SELECT jsonb_agg(to_jsonb(c) ORDER BY table_name,ordinal_position) FROM
   (SELECT table_name,column_name,ordinal_position,data_type,udt_name,is_nullable,column_default FROM information_schema.columns WHERE table_schema='public') c),
 'constraints',(SELECT jsonb_agg(to_jsonb(c) ORDER BY table_name,conname) FROM
   (SELECT t.relname AS table_name,c.conname,c.contype,pg_get_constraintdef(c.oid) AS definition FROM pg_constraint c JOIN pg_class t ON t.oid=c.conrelid JOIN pg_namespace n ON n.oid=t.relnamespace WHERE n.nspname='public') c),
 'indexes',(SELECT jsonb_agg(to_jsonb(i) ORDER BY tablename,indexname) FROM
   (SELECT tablename,indexname,indexdef FROM pg_indexes WHERE schemaname='public') i)
 )::text,'UTF8')),'hex')`;
export function makeMigrationPlan(input:unknown,files:MigrationFiles):string {
  const e=Evidence.parse(input);
  if(e.mode==='synthetic-local' && !e.database.startsWith('z2_r2_')) throw new Error('Synthetic plan requires a z2_r2_ database.');
  if(createHash('sha256').update(files.sql).digest('hex')!==MIGRATION_HASH) throw new Error('Exact approved LF 0016 bytes required.');
  if(files.baseline.length!==16 || files.baseline.at(-1)?.when!==1796300000000) throw new Error('Expected journal 0000–0015 baseline.');
  if(e.history.length!==files.baseline.length || e.history.some((row,i)=>row.created_at!==files.baseline[i].when) || new Set(e.history.map(r=>r.created_at)).size!==e.history.length) throw new Error('Complete ordered verified history required.');
  if(e.history.at(-1)?.hash!==files.baseline.at(-1)?.hash) throw new Error('0015 history hash differs from reviewed source.');
  const previous=JSON.stringify(e.history);
  const complete=JSON.stringify([...e.history,{hash:MIGRATION_HASH,created_at:MIGRATION_WHEN}]);
  const statements=files.sql.split('--> statement-breakpoint').map(s=>s.trim()).filter(Boolean);
  return `\\set ON_ERROR_STOP on
-- OFFLINE PREPARED PLAN; target ${e.targetLabel}; mode ${e.mode}.
-- Operator must separately verify approved branch/endpoint/direct URL. No credential is embedded.
-- All migration runners must share this lock; stop any uncoordinated runner first.
BEGIN;
SET LOCAL lock_timeout='2s';
SET LOCAL statement_timeout='60s';
SET LOCAL search_path=public,pg_catalog;
SELECT pg_advisory_xact_lock(hashtextextended('swervly:database-migrations',0));
LOCK TABLE drizzle.__drizzle_migrations IN SHARE ROW EXCLUSIVE MODE;
DO $z2_plan$
DECLARE actual_history jsonb; fingerprint text;
BEGIN
 IF current_database() <> ${literal(e.database)} OR current_setting('server_version_num')::int / 10000 <> 18 THEN RAISE EXCEPTION 'Migration target/version mismatch'; END IF;
 -- Installed Drizzle 0.45.4 PostgreSQL dialect declares exactly these three columns.
 IF (SELECT array_agg(column_name::text || ':' || data_type || ':' || is_nullable ORDER BY ordinal_position) FROM information_schema.columns WHERE table_schema='drizzle' AND table_name='__drizzle_migrations') IS DISTINCT FROM ARRAY['id:integer:NO','hash:text:NO','created_at:bigint:YES'] THEN RAISE EXCEPTION 'Unknown migration ledger shape'; END IF;
 IF pg_get_serial_sequence('drizzle.__drizzle_migrations','id') IS NULL OR NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conrelid='drizzle.__drizzle_migrations'::regclass AND contype='p' AND conkey=ARRAY[1]::smallint[]) THEN RAISE EXCEPTION 'Unknown migration ledger identity'; END IF;
 SELECT coalesce(jsonb_agg(jsonb_build_object('hash',hash,'created_at',created_at) ORDER BY created_at,id),'[]'::jsonb) INTO actual_history FROM drizzle.__drizzle_migrations;
 ${SCHEMA_FINGERPRINT_SQL} INTO fingerprint;
 IF actual_history = ${literal(complete)}::jsonb THEN
   IF fingerprint <> ${literal(e.afterSchemaSha256)} THEN RAISE EXCEPTION 'Applied ledger/schema disagree'; END IF;
   RETURN; -- verified exact repeat: do not execute any DDL again
 END IF;
 IF actual_history <> ${literal(previous)}::jsonb THEN RAISE EXCEPTION 'Migration history mismatch'; END IF;
 IF fingerprint <> ${literal(e.beforeSchemaSha256)} THEN RAISE EXCEPTION 'Baseline schema mismatch'; END IF;
 ${statements.map(stmt=>'EXECUTE '+literal(stmt)+';').join('\n ')}
 INSERT INTO drizzle.__drizzle_migrations(hash,created_at) VALUES (${literal(MIGRATION_HASH)},${MIGRATION_WHEN});
 -- Z2_TEST_FAILURE_POINT (tests inject a failure here, never a CLI flag)
 ${SCHEMA_FINGERPRINT_SQL} INTO fingerprint;
 IF fingerprint <> ${literal(e.afterSchemaSha256)} THEN RAISE EXCEPTION 'Post-migration schema mismatch'; END IF;
END $z2_plan$;
COMMIT;
`;
}
