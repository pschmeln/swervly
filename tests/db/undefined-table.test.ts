import { describe, expect, it } from "vitest";
import { isUndefinedTable } from "@/lib/db-errors";

describe("isUndefinedTable", () => {
  const pg = (code: string) => Object.assign(new Error("x"), { code });

  it("matches 42P01 thrown directly (db.batch) or as the cause (single query)", () => {
    expect(isUndefinedTable(pg("42P01"))).toBe(true);
    expect(isUndefinedTable(new Error("Failed query", { cause: pg("42P01") }))).toBe(true);
  });

  it("ignores every other SQLSTATE, plain errors and message text", () => {
    expect(isUndefinedTable(pg("42703"))).toBe(false);
    expect(isUndefinedTable(pg("23505"))).toBe(false);
    expect(isUndefinedTable(new Error('relation "ai_usage" does not exist'))).toBe(false);
    expect(isUndefinedTable(null)).toBe(false);
  });
});
