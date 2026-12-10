import { readFileSync } from "node:fs";
import path from "node:path";
import { getTableConfig } from "drizzle-orm/pg-core";
import { describe, expect, it } from "vitest";
import { advisorChatMessages, aiUsage, coopFeedback } from "@/db/schema";

const root = path.resolve(__dirname, "../..");
const sql = readFileSync(path.join(root, "drizzle/0015_ai_advisor_feedback.sql"), "utf8");
const journal = JSON.parse(readFileSync(path.join(root, "drizzle/meta/_journal.json"), "utf8")) as {
  entries: { idx: number; when: number; tag: string }[];
};

describe("migration-0015-shape", () => {
  it("is in the journal after 0014, with room for Ziang's 0016 at +1000", () => {
    const e14 = journal.entries.find((e) => e.tag === "0014_drop_legacy_columns")!;
    const e15 = journal.entries.find((e) => e.tag === "0015_ai_advisor_feedback")!;
    expect(e15.idx).toBe(15);
    expect(e15.when).toBeGreaterThan(e14.when);
    expect(e15.when).toBe(1796300000000);
    const after = journal.entries.filter((e) => e.when > e15.when);
    expect(after.every((e) => e.when >= e15.when + 1000)).toBe(true);
  });

  it("only creates tables: no ALTER of existing columns, no DROP, no DELETE", () => {
    const statements = sql
      .split("--> statement-breakpoint")
      .map((part) => part.replace(/^--.*$/gm, "").trim())
      .filter(Boolean);
    expect(statements.every((s) => /^(CREATE TABLE|CREATE INDEX|ALTER TABLE "\w+" ADD CONSTRAINT)/.test(s))).toBe(true);
    const alters = sql.match(/ALTER TABLE "(\w+)"/g) ?? [];
    expect(new Set(alters.map((a) => a.split('"')[1]))).toEqual(new Set(["ai_usage", "advisor_chat_messages", "coop_feedback"]));
    expect(sql.match(/ALTER TABLE "\w+" (\w+)/g)?.every((a) => a.endsWith("ADD"))).toBe(true);
  });

  it.each([
    ["ai_usage", "user_id", "users"],
    ["advisor_chat_messages", "advisor_user_id", "users"],
    ["coop_feedback", "author_user_id", "users"],
  ])("deleting the account removes %s rows (%s cascades)", (table, column, target) => {
    expect(sql).toContain(
      `ALTER TABLE "${table}" ADD CONSTRAINT "${table}_${column}_${target}_id_fk" FOREIGN KEY ("${column}") REFERENCES "public"."${target}"("id") ON DELETE cascade`,
    );
  });

  it("keeps feedback when an employer is deleted (employer link cleared)", () => {
    expect(sql).toMatch(/"coop_feedback_employer_id_employers_id_fk" .* ON DELETE set null/);
  });

  it("matches schema.ts: same columns and cascades", () => {
    for (const table of [aiUsage, advisorChatMessages, coopFeedback]) {
      const config = getTableConfig(table);
      for (const column of config.columns) {
        expect(sql, `${config.name}.${column.name}`).toContain(`"${column.name}" `);
      }
      for (const fk of config.foreignKeys) {
        const ref = fk.reference();
        const name = `${config.name}_${ref.columns[0].name}_${getTableConfig(ref.foreignTable).name}_id_fk`;
        expect(sql).toContain(`"${name}"`);
        expect(sql).toMatch(new RegExp(`"${name}" .* ON DELETE ${fk.onDelete}`));
      }
      for (const check of config.checks) expect(sql).toContain(`"${check.name}"`);
      for (const index of config.indexes) expect(sql).toContain(`"${index.config.name}"`);
    }
  });

  it("indexes the columns the export and cascades filter on", () => {
    expect(sql).toContain(`CREATE INDEX "coop_feedback_author_idx" ON "coop_feedback" USING btree ("author_user_id");`);
    expect(sql).toContain(`CREATE INDEX "advisor_chat_messages_school_idx" ON "advisor_chat_messages" USING btree ("school_id");`);
    expect(sql).toContain(`CREATE INDEX "ai_usage_user_feature_created_idx" ON "ai_usage" USING btree ("user_id","feature","created_at");`);
    expect(sql.match(/CREATE INDEX/g)).toHaveLength(5);
  });

  it("caps coop_feedback text at 2000 characters and allows only the listed values", () => {
    expect(sql).toContain(`char_length("coop_feedback"."body") between 1 and 2000`);
    expect(sql).toContain(`in ('workload', 'mentorship', 'safety', 'pay', 'culture', 'other')`);
    expect(sql).toContain(`in ('visible', 'hidden')`);
    expect(sql).toContain(`"show_name" boolean DEFAULT false NOT NULL`);
    expect(sql).toContain(`in ('user', 'assistant', 'tool')`);
  });
});
