/** Opt-in local PG18 only. This is not a Neon acceptance test and never reads DATABASE_URL. */
import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { readFileSync, readdirSync } from "node:fs";
import { beforeAll, describe, expect, it } from "vitest";
const container = "swervly-ziang-z2-pg18";
function sql(input: string): string {
  if (process.env.ZIANG_Z2_PG_CONTAINER !== container) throw new Error("Explicit local Z2 container required");
  const info = JSON.parse(execFileSync("docker", ["inspect", container], {encoding:"utf8"}))[0];
  if (info.Config.Labels["codex.task"] !== "ziang-z2-0016" || info.HostConfig.NetworkMode !== "none" ||
      Object.keys(info.HostConfig.PortBindings ?? {}).length) throw new Error("Unsafe local PG target");
  return execFileSync("docker", ["exec", "-i", container, "psql", "-X", "-qAt", "-v", "ON_ERROR_STOP=1", "-U", "postgres"],
    {input, encoding:"utf8", stdio:["pipe","pipe","pipe"]}).trim();
}
const A="11111111-1111-4111-8111-111111111111", B="22222222-2222-4222-8222-222222222222";
const OLD="33333333-3333-4333-8333-333333333333", PA="44444444-4444-4444-8444-444444444444", PB="55555555-5555-4555-8555-555555555555";
const SKILL="onet:2.A.1.e";
const suite=process.env.ZIANG_Z2_PG_CONTAINER ? describe : describe.skip;
suite("Z2 local PG18: actual baseline, preservation, ownership and cascades", {timeout:60000}, () => {
  let beforePlan: Record<string,unknown>, afterPlan: Record<string,unknown>, beforeCounts="", afterCounts="", beforeP1="", afterP1="";
  const counts="SELECT json_build_array((SELECT count(*) FROM users),(SELECT count(*) FROM action_plans),(SELECT count(*) FROM action_tasks),(SELECT count(*) FROM action_skill_progress),(SELECT count(*) FROM skills),(SELECT count(*) FROM ai_usage))::text";
  const p1="SELECT md5(json_agg(x ORDER BY table_name,ordinal_position)::text) FROM (SELECT table_name,column_name,data_type,is_nullable,column_default,ordinal_position FROM information_schema.columns WHERE table_schema='public' AND table_name IN ('ai_usage','advisor_chat_messages','coop_feedback')) x";
  beforeAll(() => {
    expect(sql("SHOW server_version_num")).toMatch(/^18/);
    sql("DROP SCHEMA public CASCADE;CREATE SCHEMA public;CREATE EXTENSION IF NOT EXISTS vector;");
    const files=readdirSync("drizzle").filter(file=>/^00(?:0\d|1[0-5])_.*\.sql$/.test(file)).sort();
    expect(files).toHaveLength(16);
    for(const file of files.filter(file=>!file.startsWith("0015"))) sql(readFileSync("drizzle/"+file,"utf8"));
    const migration=readFileSync("drizzle/0016_skills_projects_feedback.sql","utf8");
    const hash=createHash("sha256").update(readFileSync("drizzle/0016_skills_projects_feedback.sql")).digest("hex");
    sql("CREATE SCHEMA IF NOT EXISTS drizzle; CREATE TABLE IF NOT EXISTS drizzle.__drizzle_migrations (id serial PRIMARY KEY, hash text NOT NULL, created_at bigint);");
    sql("TRUNCATE drizzle.__drizzle_migrations;");
    const journal=JSON.parse(readFileSync("drizzle/meta/_journal.json","utf8")) as {entries:{tag:string;when:number}[]};
    for(const entry of journal.entries.filter(e=>e.when<=1796300000000)) {
      const previousHash=createHash("sha256").update(readFileSync(`drizzle/${entry.tag}.sql`)).digest("hex");
      sql(`INSERT INTO drizzle.__drizzle_migrations(hash,created_at) VALUES('${previousHash}',${entry.when});`);
    }
    const ledger=`INSERT INTO drizzle.__drizzle_migrations(hash,created_at) VALUES('${hash}',1796300001000);`;
    expect(()=>sql("BEGIN;"+migration+"COMMIT;")).toThrow();
    expect(sql("SELECT to_regclass('public.action_skills') IS NULL")).toBe("t");
    sql(readFileSync("drizzle/"+files.find(file=>file.startsWith("0015"))!,"utf8"));
    sql(`INSERT INTO users(id,clerk_id,email) VALUES ('${A}','synthetic-z2-a','a@example.invalid'),('${B}','synthetic-z2-b','b@example.invalid');
      INSERT INTO skills(name,normalized_name,kind) VALUES ('Synthetic legacy UUID skill','synthetic-legacy','technical');
      INSERT INTO action_plans(id,user_id,goal_node_id,goal_level,goal_title,goal_source,draft_source,status,weekly_hours,horizon_weeks)
      VALUES ('${OLD}','${A}','occ:onet:17-2141.00','occupation','Synthetic old title','manual','template_v1','active',4,8);
      INSERT INTO action_tasks(id,plan_id,user_id,title,status,sort_order,origin,explanation) VALUES(gen_random_uuid(),'${OLD}','${A}','Synthetic old task','done',0,'template','Synthetic');
      INSERT INTO action_skill_progress(id,plan_id,user_id,skill_name,scope,evidence,skill_source,origin_key,explanation) VALUES(gen_random_uuid(),'${OLD}','${A}','Synthetic','shared','known','onet','synthetic-old','Synthetic');
      INSERT INTO ai_usage(user_id,feature,model) VALUES('${A}','project_gen','synthetic-only');`);
    beforePlan=JSON.parse(sql(`SELECT to_jsonb(p)::text FROM action_plans p WHERE id='${OLD}'`));
    beforeCounts=sql(counts); beforeP1=sql(p1);
    expect(()=>sql("BEGIN;SET LOCAL lock_timeout='2s';"+migration+ledger+"SELECT 1/0;COMMIT;")).toThrow();
    expect(sql("SELECT to_regclass('public.action_skills') IS NULL")).toBe("t");
    expect(sql("SELECT count(*) FROM drizzle.__drizzle_migrations WHERE created_at=1796300001000")).toBe("0");
    sql("BEGIN;SET LOCAL lock_timeout='2s';SET LOCAL statement_timeout='60s';"+migration+ledger+"COMMIT;");
    afterCounts=sql(counts); afterP1=sql(p1);
    afterPlan=JSON.parse(sql(`SELECT to_jsonb(p)::text FROM action_plans p WHERE id='${OLD}'`));
    sql(`INSERT INTO action_skills(id,name,family,source) VALUES('${SKILL}','Mathematics','Math','onet');
      INSERT INTO occupation_skills VALUES('occ:onet:17-2141.00','${SKILL}',5,4);
      INSERT INTO student_skills(user_id,skill_id,rating,source) VALUES('${A}','${SKILL}',2,'self'),('${B}','${SKILL}',5,'project');
      INSERT INTO action_plans(id,user_id,goal_node_id,goal_level,goal_title,goal_source,draft_source,status,kind)
      VALUES('${PA}','${A}','occ:onet:17-2141.00','occupation','Synthetic A','manual','ai_project_v1','draft','skill_project'),
            ('${PB}','${B}','occ:onet:17-2141.00','occupation','Synthetic B','manual','ai_project_v1','draft','skill_project');`);
  },60000);
  it("commits exact SQL hash and journal timestamp with DDL after failed transaction rollback", () => {
    const hash=createHash("sha256").update(readFileSync("drizzle/0016_skills_projects_feedback.sql")).digest("hex");
    expect(sql("SELECT hash FROM drizzle.__drizzle_migrations WHERE created_at=1796300001000")).toBe(hash);
    expect(sql("SELECT count(*) FROM drizzle.__drizzle_migrations WHERE created_at=1796300001000")).toBe("1");
    expect(sql("SELECT max(created_at) FROM drizzle.__drizzle_migrations WHERE created_at<1796300001000")).toBe("1796300000000");
    expect(sql("SELECT to_regclass('public.action_skills') IS NOT NULL")).toBe("t");
  });
  it("preserves all old counts, values, legacy defaults and Peter-owned table definitions", () => {
    expect(afterCounts).toBe(beforeCounts); expect(afterP1).toBe(beforeP1);
    for(const [key,value] of Object.entries(beforePlan)) expect(afterPlan[key]).toEqual(value);
    expect(afterPlan.kind).toBe("legacy"); expect(afterPlan.adjustment_count).toBe(0);
    expect(sql("SELECT count(*) FROM skills WHERE normalized_name='synthetic-legacy'")).toBe("1");
  });
  it("keeps the UUID skills table distinct and points occupation/student skill FKs to action_skills", () => {
    expect(sql("SELECT data_type FROM information_schema.columns WHERE table_name='skills' AND column_name='id'")).toBe("uuid");
    expect(sql("SELECT data_type FROM information_schema.columns WHERE table_name='action_skills' AND column_name='id'")).toBe("text");
    const refs=sql("SELECT confrelid::regclass::text FROM pg_constraint WHERE conname IN ('occupation_skills_skill_id_action_skills_id_fk','student_skills_skill_id_action_skills_id_fk') ORDER BY conname");
    expect(refs.split("\n")).toEqual(["action_skills","action_skills"]);
  });
  it("rejects invalid and duplicate ratings, missing catalog IDs and invalid timeframe ranges", () => {
    for(const rating of [0,6]) expect(()=>sql(`UPDATE student_skills SET rating=${rating} WHERE user_id='${A}'`)).toThrow();
    expect(()=>sql(`INSERT INTO student_skills(user_id,skill_id,rating,source) VALUES('${A}','${SKILL}',3,'self')`)).toThrow();
    expect(()=>sql(`INSERT INTO student_skills(user_id,skill_id,rating,source) VALUES('${A}','onet:missing',3,'self')`)).toThrow();
    for(const patch of ["hours_per_week=0","total_weeks=17","budget_usd=301","adjustment_count=-1"]) expect(()=>sql(`UPDATE action_plans SET ${patch} WHERE id='${PA}'`)).toThrow();
  });
  it("rejects cross-user tasks, chats, check-ins and service feedback at FK level", () => {
    expect(()=>sql(`INSERT INTO action_tasks(id,plan_id,user_id,title,status,sort_order,origin,explanation) VALUES(gen_random_uuid(),'${PA}','${B}','Synthetic','todo',0,'ai','Synthetic')`)).toThrow();
    expect(()=>sql(`INSERT INTO project_chat_messages(id,plan_id,user_id,role,content) VALUES(gen_random_uuid(),'${PA}','${B}','user','Synthetic')`)).toThrow();
    expect(()=>sql(`INSERT INTO project_checkins(id,plan_id,user_id,week_number,difficulty) VALUES(gen_random_uuid(),'${PA}','${B}',1,'about_right')`)).toThrow();
    expect(()=>sql(`INSERT INTO service_feedback(id,plan_id,user_id,context,rating) VALUES(gen_random_uuid(),'${PA}','${B}','project_complete',5)`)).toThrow();
  });
  it("checks role/content/difficulty/week and feedback uniqueness without accepting invalid data", () => {
    expect(()=>sql(`INSERT INTO project_chat_messages(id,plan_id,user_id,role,content) VALUES(gen_random_uuid(),'${PA}','${A}','system','Synthetic')`)).toThrow();
    expect(()=>sql(`INSERT INTO project_checkins(id,plan_id,user_id,week_number,difficulty) VALUES(gen_random_uuid(),'${PA}','${A}',0,'about_right')`)).toThrow();
    expect(()=>sql(`INSERT INTO service_feedback(id,user_id,context,rating) VALUES(gen_random_uuid(),'${A}','project_complete',6)`)).toThrow();
    for(const [plan,user] of [[PA,A],[PB,B]]) sql(`INSERT INTO project_chat_messages VALUES(gen_random_uuid(),'${plan}','${user}','user','Synthetic',now());
      INSERT INTO project_checkins(id,plan_id,user_id,week_number,difficulty) VALUES(gen_random_uuid(),'${plan}','${user}',1,'about_right');
      INSERT INTO service_feedback(id,plan_id,user_id,context,rating) VALUES(gen_random_uuid(),'${plan}','${user}','project_complete',5);`);
    expect(()=>sql(`INSERT INTO project_checkins(id,plan_id,user_id,week_number,difficulty) VALUES(gen_random_uuid(),'${PA}','${A}',1,'too_easy')`)).toThrow();
    expect(()=>sql(`INSERT INTO service_feedback(id,plan_id,user_id,context,rating) VALUES(gen_random_uuid(),'${PA}','${A}','project_complete',4)`)).toThrow();
  });
  it("SET NULL and composite ownership coexist; user deletion removes only A data and retains B/catalog", () => {
    const beforeB=sql(`SELECT md5(json_agg(x ORDER BY id)::text) FROM (SELECT * FROM service_feedback WHERE user_id='${B}') x`);
    sql(`DELETE FROM action_plans WHERE id='${PA}'`);
    expect(sql(`SELECT count(*) FROM service_feedback WHERE user_id='${A}' AND plan_id IS NULL`)).toBe("1");
    expect(sql(`SELECT count(*) FROM project_chat_messages WHERE user_id='${A}'`)).toBe("0");
    expect(sql(`SELECT count(*) FROM project_checkins WHERE user_id='${A}'`)).toBe("0");
    sql(`DELETE FROM users WHERE id='${A}'`);
    for(const table of ["action_plans","action_tasks","action_skill_progress","student_skills","project_chat_messages","project_checkins","service_feedback"]) expect(sql(`SELECT count(*) FROM ${table} WHERE user_id='${A}'`)).toBe("0");
    expect(sql(`SELECT md5(json_agg(x ORDER BY id)::text) FROM (SELECT * FROM service_feedback WHERE user_id='${B}') x`)).toBe(beforeB);
    expect(sql("SELECT count(*) FROM action_skills")).toBe("1");
    expect(sql("SELECT count(*) FROM skills")).toBe("1");
  });
});
