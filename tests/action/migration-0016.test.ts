import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

const SQL = readFileSync("drizzle/0016_skills_projects_feedback.sql", "utf8");
const statements = SQL.split("--> statement-breakpoint").map((part) => part.replace(/^--.*$/gm, "").trim()).filter(Boolean);
const journal = JSON.parse(readFileSync("drizzle/meta/_journal.json", "utf8")) as { entries: { idx: number; tag: string; when: number }[] };

describe("migration 0016 (plan Z2)", () => {
  it("only adds: no DROP TABLE, DROP COLUMN, TRUNCATE, DELETE or UPDATE", () => {
    for (const statement of statements) {
      expect(statement).not.toMatch(/\b(drop\s+table|drop\s+column|truncate|delete\s+from|update\s+")/i);
    }
  });

  it("drops only the three checks it widens, and re-adds each in the next statement with every old value kept", () => {
    const drops = statements.filter((statement) => /drop constraint/i.test(statement));
    expect(drops.map((statement) => /DROP CONSTRAINT "([a-z_]+)"/.exec(statement)![1])).toEqual([
      "action_plans_status",
      "action_plans_draft_source",
      "action_tasks_origin",
    ]);
    for (const drop of drops) {
      const name = /DROP CONSTRAINT "([a-z_]+)"/.exec(drop)![1];
      const next = statements[statements.indexOf(drop) + 1];
      expect(next).toContain(`ADD CONSTRAINT "${name}"`);
    }
    expect(SQL).toContain(`in ('draft', 'active', 'archived')`);
    expect(SQL).toContain(`in ('template_v1', 'ai_project_v1')`);
    expect(SQL).toContain(`in ('template', 'user', 'preserved', 'ai')`);
  });

  it("every column added to an existing table is nullable or has a default", () => {
    for (const statement of statements.filter((item) => /ADD COLUMN/i.test(item))) {
      if (/NOT NULL/i.test(statement)) expect(statement).toMatch(/DEFAULT/i);
    }
  });

  it("every new table that holds a student's rows cascades when the user is deleted", () => {
    for (const table of ["student_skills", "project_chat_messages", "project_checkins", "service_feedback"]) {
      expect(SQL).toMatch(new RegExp(`ALTER TABLE "${table}" ADD CONSTRAINT "${table}_user_id_users_id_fk" FOREIGN KEY \\("user_id"\\) REFERENCES "public"."users"\\("id"\\) ON DELETE cascade`));
    }
    // Chats and check-ins point at (plan, user) together, so they can't sit under another user's plan.
    expect(SQL).toContain(`"project_chat_messages_plan_user_fk" FOREIGN KEY ("plan_id","user_id") REFERENCES "public"."action_plans"("id","user_id") ON DELETE cascade`);
    expect(SQL).toContain(`"project_checkins_plan_user_fk" FOREIGN KEY ("plan_id","user_id") REFERENCES "public"."action_plans"("id","user_id") ON DELETE cascade`);
  });

  it("uses action_skills, never the existing skills table", () => {
    expect(SQL).not.toMatch(/(CREATE|ALTER) TABLE "skills"/);
    expect(SQL).not.toMatch(/REFERENCES "public"\."skills"/);
  });

  it("follows actual P1 migration 0015 with exactly a 1000ms journal offset", () => {
    const entry = journal.entries.find((item) => item.tag === "0016_skills_projects_feedback")!;
    expect(entry.idx).toBe(16);
    expect(entry.when).toBe(1796300001000);
    expect(entry.when).toBe(journal.entries.find(item=>item.idx===15)!.when+1000);
    expect(entry.when).toBeGreaterThan(journal.entries.find((item) => item.tag === "0014_drop_legacy_columns")!.when);
  });
});

it("checks the P1 baseline before altering old rows and preserves feedback ownership", () => {
  expect(SQL.indexOf("0016 requires the P1 / 0015 baseline")).toBeLessThan(SQL.indexOf('ALTER TABLE "action_plans"'));
  for (const table of ["ai_usage", "advisor_chat_messages", "coop_feedback"]) expect(SQL).toContain("to_regclass('public." + table + "')");
  expect(SQL).toContain('"service_feedback_plan_user_fk" FOREIGN KEY ("plan_id","user_id") REFERENCES "public"."action_plans"("id","user_id") ON DELETE no action');
  expect(SQL).toContain('"service_feedback_plan_id_action_plans_id_fk" FOREIGN KEY ("plan_id") REFERENCES "public"."action_plans"("id") ON DELETE set null');
  for (const table of ["project_chat_messages", "project_checkins", "service_feedback"]) expect(SQL).toContain('"' + table + '_user_idx"');
});
