import { describe, expect, it } from "vitest";
import { isMissingActionRelation, isMissingOptionalActionTable, isUniqueViolation } from "@/features/action/db-errors";

describe("Action db error classification", () => {
  it("detects unique violations by SQLSTATE 23505", () => {
    expect(isUniqueViolation({ code: "23505" })).toBe(true);
    expect(isUniqueViolation({ cause: { code: "23505" } })).toBe(true);
    expect(isUniqueViolation(new Error("duplicate"))).toBe(false);
  });

  it("detects missing Action relations only", () => {
    expect(isMissingActionRelation(new Error('relation "action_plans" does not exist'))).toBe(true);
    expect(isMissingActionRelation(new Error("action_tasks: undefined_table"))).toBe(true);
    expect(isMissingActionRelation(new Error("action_skill_progress: 42P01"))).toBe(true);
    expect(isMissingActionRelation(new Error('column "kind" of relation "action_plans" does not exist'))).toBe(false);
    expect(isMissingActionRelation(new Error('column "week_number" of relation "action_tasks" does not exist'))).toBe(false);
    expect(isMissingActionRelation(new Error('relation "career_atlas_marks" does not exist'))).toBe(false);
    expect(isMissingActionRelation(new Error("connection reset"))).toBe(false);
    expect(isMissingOptionalActionTable(new Error('relation "student_skills" does not exist'))).toBe(true);
    expect(isMissingOptionalActionTable(new Error('relation "action_skills" does not exist'))).toBe(true);
    expect(isMissingOptionalActionTable(new Error('column "rating" of relation "student_skills" does not exist'))).toBe(false);
    expect(isMissingOptionalActionTable(new Error('relation "action_plans" does not exist'))).toBe(false);
  });

  it("walks drizzle Failed-query wrappers to the cause", () => {
    const wrapped = new Error('Failed query: select * from "action_plans"');
    wrapped.cause = new Error('relation "action_plans" does not exist');
    expect(isMissingActionRelation(wrapped)).toBe(true);

    const other = new Error('Failed query: select * from "action_plans"');
    other.cause = new Error("connection reset by peer");
    expect(isMissingActionRelation(other)).toBe(false);
  });
});
