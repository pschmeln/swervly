import { createHash } from "node:crypto";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

// A drizzle instance that only builds SQL. It records each statement and answers from a small model
// of coop_feedback that applies the school and status filters only when the SQL really has them.
const captured: { sql: string; params: unknown[] }[] = [];
vi.mock("@/db", async () => {
  const { drizzle } = await import("drizzle-orm/pg-proxy");
  const db = drizzle(async (sql, params) => {
    captured.push({ sql, params });
    return { rows: model(sql, params) };
  });
  return { db };
});

import type { User } from "@/db/schema";
import type { ApprovedAdvisor } from "@/features/advisors/server";
import { advisorCoopFeedback, hideCoopFeedback, requireFeedbackAdvisor } from "@/features/coop-feedback/advisor";

const UC = "00000000-0000-4000-8000-0000000000c1";
const OSU = "00000000-0000-4000-8000-0000000000c2";
const EMPLOYER = "00000000-0000-4000-8000-0000000000e1";
const NOW = new Date("2026-12-09T12:00:00.000Z"); // the Wednesday after Monday 2026-12-07
const ucAdvisor: ApprovedAdvisor = { userId: "00000000-0000-4000-8000-0000000000ad", displayName: "Pat Lee", school: { id: UC, name: "University of Cincinnati" }, fullAccess: true };
const osuAdvisor: ApprovedAdvisor = { userId: "00000000-0000-4000-8000-0000000000ae", displayName: "Sam Ray", school: { id: OSU, name: "Ohio State" }, fullAccess: true };

type StoredRow = {
  id: string;
  schoolId: string;
  authorUserId: string;
  authorEmail: string;
  employerId: string | null;
  employerName: string;
  category: string;
  body: string;
  showName: boolean;
  status: "visible" | "hidden";
  createdAt: string;
};

let stored: StoredRow[] = [];
let approved: { email: string; school: string } | null = null;
/** Authors who have an advisor_accounts row (any status). */
let advisorAuthors = new Set<string>();

function feedback(n: number, overrides: Partial<StoredRow>): StoredRow {
  const author = `00000000-0000-4000-8000-00000000a${String(n).padStart(3, "0")}`;
  return {
    id: `00000000-0000-4000-8000-00000000f${String(n).padStart(3, "0")}`,
    schoolId: UC,
    authorUserId: author,
    authorEmail: `student${n}@mail.uc.edu`,
    employerId: EMPLOYER,
    employerName: "Medtronic",
    category: "workload",
    body: `Body ${n}`,
    showName: false,
    status: "visible",
    createdAt: "2026-11-20T10:00:00.000Z",
    ...overrides,
  };
}

function model(sql: string, params: unknown[]): unknown[] {
  if (sql.startsWith('select "coop_feedback"."id"')) {
    const salt = params[0];
    const schoolFiltered = /"coop_feedback"\."school_id" = \$\d+/.test(sql);
    const statusFiltered = /"coop_feedback"\."status" = \$\d+/.test(sql) && params.includes("visible");
    // The advisor and founder filters apply only when the SQL really has them.
    const advisorsLeftOut =
      /left join "advisor_accounts" on "advisor_accounts"\."user_id" = "users"\."id"/.test(sql) && /"advisor_accounts"\."user_id" is null/.test(sql);
    const founderMatch = sql.match(/not \(lower\("users"\."email"\) = any\(string_to_array\(\$(\d+), ','\)\)\)/);
    const founders = founderMatch ? String(params[Number(founderMatch[1]) - 1]).split(",").filter(Boolean) : [];
    return stored
      .filter((row) => (!schoolFiltered || params.includes(row.schoolId)) && (!statusFiltered || row.status === "visible"))
      .filter((row) => !(advisorsLeftOut && advisorAuthors.has(row.authorUserId)))
      .filter((row) => !founders.includes(row.authorEmail.toLowerCase()))
      .map((row) => [
        row.id,
        row.employerId,
        row.employerId ? "Medtronic" : null,
        row.employerName,
        row.category,
        row.body,
        row.showName,
        row.createdAt,
        createHash("md5").update(`${row.authorUserId}${String(salt)}`).digest("hex"),
        row.showName ? row.authorEmail : null,
      ]);
  }
  if (sql.startsWith('update "coop_feedback"')) {
    for (const row of stored) {
      if (params.includes(row.id) && params.includes(row.schoolId) && row.status === "visible") row.status = "hidden";
    }
    return [];
  }
  if (sql.includes('from "advisor_accounts"')) {
    return approved && params.includes(approved.school) ? [["Pat Lee", UC, "University of Cincinnati"]] : [];
  }
  return [];
}

const advisorRead = () => captured.find((statement) => statement.sql.startsWith('select "coop_feedback"."id"'))!;
const updates = () => captured.filter((statement) => statement.sql.startsWith('update "coop_feedback"'));

beforeEach(() => {
  captured.length = 0;
  stored = [feedback(1, {}), feedback(2, {}), feedback(3, {}), feedback(4, { schoolId: OSU, authorEmail: "osu@osu.edu" })];
  approved = null;
  advisorAuthors = new Set();
  process.env.FOUNDER_EMAILS = "founder@mail.uc.edu";
});
afterEach(() => {
  delete process.env.FOUNDER_EMAILS;
});

describe("the advisor query", () => {
  it("filters by the advisor's own school and visible items, and never selects author_user_id bare", async () => {
    await advisorCoopFeedback(ucAdvisor, NOW);
    const { sql, params } = advisorRead();
    expect(params).toContain(UC);
    expect(params).not.toContain(OSU);
    expect(params).toContain("visible");
    // The only use of author_user_id: inside a salted md5, and in the join to users.
    const uses = sql.match(/"coop_feedback"\."author_user_id"/g) ?? [];
    expect(uses).toHaveLength(2);
    expect(sql).toMatch(/md5\("coop_feedback"\."author_user_id"::text \|\| \$1\)/);
    expect(sql).toMatch(/"users"\."id" = "coop_feedback"\."author_user_id"/);
    // The email is only selected through "case when show_name".
    expect(sql).toMatch(/case when "coop_feedback"\."show_name" then "users"\."email" end/);
  });

  it("uses a fresh salt on every request, so author keys can't be linked across requests", async () => {
    await advisorCoopFeedback(ucAdvisor, NOW);
    await advisorCoopFeedback(ucAdvisor, NOW);
    const salts = captured.filter((statement) => statement.sql.startsWith('select "coop_feedback"."id"')).map((statement) => statement.params[0]);
    expect(salts).toHaveLength(2);
    expect(salts[0]).not.toBe(salts[1]);
  });

  it("a school-A advisor sees school A's feedback; a school-B advisor sees none of it", async () => {
    const uc = await advisorCoopFeedback(ucAdvisor, NOW);
    expect(uc.groups[0].items.map((item) => item.body).sort()).toEqual(["Body 1", "Body 2", "Body 3"]);
    const osu = await advisorCoopFeedback(osuAdvisor, NOW);
    const text = JSON.stringify(osu);
    for (const body of ["Body 1", "Body 2", "Body 3"]) expect(text).not.toContain(body);
    expect(osu.groups).toEqual([]); // OSU has 1 author: below the threshold
  });

  it("returns no author id or anonymous author email, whatever the rows", async () => {
    stored.push(feedback(5, { showName: true, authorEmail: "signed@mail.uc.edu", createdAt: "2026-12-09T09:00:00.000Z" }));
    const text = JSON.stringify(await advisorCoopFeedback(ucAdvisor, NOW));
    for (const row of stored) {
      expect(text).not.toContain(row.authorUserId);
      if (!row.showName) expect(text).not.toContain(row.authorEmail);
    }
    expect(text).toContain("signed@mail.uc.edu");
  });

  it("hidden items are not shown and don't count toward the threshold", async () => {
    stored[0].status = "hidden";
    const view = await advisorCoopFeedback(ucAdvisor, NOW);
    expect(view.groups).toEqual([]);
    expect(view.waitingEmployers).toBe(1);
  });
});

describe("advisors and founders never count toward a threshold (MAJ2)", () => {
  it("the query leaves out rows by anyone with an advisor_accounts row, joined on users.id", async () => {
    await advisorCoopFeedback(ucAdvisor, NOW);
    const { sql } = advisorRead();
    expect(sql).toMatch(/left join "advisor_accounts" on "advisor_accounts"\."user_id" = "users"\."id"/);
    expect(sql).toMatch(/"advisor_accounts"\."user_id" is null/);
  });

  it("an advisor's own item can't be the third student: the group waits", async () => {
    advisorAuthors.add(stored[2].authorUserId);
    const view = await advisorCoopFeedback(ucAdvisor, NOW);
    expect(view.groups).toEqual([]);
    expect(view.waitingEmployers).toBe(1);
  });

  it("a founder's item can't be the third student either, matched without case", async () => {
    process.env.FOUNDER_EMAILS = "Student3@MAIL.uc.edu, founder@mail.uc.edu";
    const view = await advisorCoopFeedback(ucAdvisor, NOW);
    expect(view.groups).toEqual([]);
    const { params } = advisorRead();
    expect(params).toContain("student3@mail.uc.edu,founder@mail.uc.edu");
  });

  it("with no founders set, nobody is left out", async () => {
    delete process.env.FOUNDER_EMAILS;
    expect((await advisorCoopFeedback(ucAdvisor, NOW)).groups[0].items).toHaveLength(3);
  });

  it("sock-puppet (Grok attack 2): an advisor's item next to one student's lone item never releases it", async () => {
    const victim = feedback(7, { createdAt: "2026-12-03T10:00:00.000Z" });
    const puppet = feedback(8, { createdAt: "2026-12-03T10:00:00.000Z" });
    advisorAuthors.add(puppet.authorUserId);
    stored.push(victim, puppet);
    const bodies = (await advisorCoopFeedback(ucAdvisor, NOW)).groups.flatMap((group) => group.items.map((item) => item.body));
    expect(bodies.sort()).toEqual(["Body 1", "Body 2", "Body 3"]);
  });
});

describe("hiding an item", () => {
  it("hides an item the advisor can see, scoped to the advisor's school", async () => {
    await expect(hideCoopFeedback(ucAdvisor, stored[0].id, NOW)).resolves.toEqual({ id: stored[0].id });
    expect(stored[0].status).toBe("hidden");
    expect(updates()[0].params).toContain(UC);
  });

  it("hiding one of 3 students' items sends the group back to 'waiting'", async () => {
    expect((await advisorCoopFeedback(ucAdvisor, NOW)).groups).toHaveLength(1);
    await hideCoopFeedback(ucAdvisor, stored[1].id, NOW);
    const view = await advisorCoopFeedback(ucAdvisor, NOW);
    expect(view.groups).toEqual([]);
    expect(view.waitingEmployers).toBe(1);
    // The other two items can no longer be hidden either: they aren't visible.
    await expect(hideCoopFeedback(ucAdvisor, stored[0].id, NOW)).rejects.toMatchObject({ status: 404 });
  });

  it("another school's item is not found, and nothing is written", async () => {
    await expect(hideCoopFeedback(osuAdvisor, stored[0].id, NOW)).rejects.toMatchObject({ status: 404 });
    expect(updates()).toHaveLength(0);
    expect(stored[0].status).toBe("visible");
  });

  it("an item below the threshold is not found, so ids can't be probed", async () => {
    await expect(hideCoopFeedback(osuAdvisor, stored[3].id, NOW)).rejects.toMatchObject({ status: 404 });
    expect(updates()).toHaveLength(0);
  });

  it("an item waiting for the next weekly release is not found", async () => {
    stored.push(feedback(6, { createdAt: "2026-12-08T10:00:00.000Z" }));
    await expect(hideCoopFeedback(ucAdvisor, stored[4].id, NOW)).rejects.toMatchObject({ status: 404 });
    expect(updates()).toHaveLength(0);
  });
});

describe("who gets the advisor feedback page (L3)", () => {
  it("an approved advisor who isn't a founder gets not found, before any advisor query", async () => {
    approved = { email: "pat@mail.uc.edu", school: "mail.uc.edu" };
    const user = { id: ucAdvisor.userId, email: "pat@mail.uc.edu", school: "mail.uc.edu" } as User;
    await expect(requireFeedbackAdvisor(user)).rejects.toMatchObject({ status: 404 });
    expect(captured).toHaveLength(0);
  });

  it("a founder who is not an approved advisor gets not found", async () => {
    const user = { id: ucAdvisor.userId, email: "founder@mail.uc.edu", school: "mail.uc.edu" } as User;
    await expect(requireFeedbackAdvisor(user)).rejects.toMatchObject({ status: 404 });
  });

  it("a founder who is an approved advisor gets their own school", async () => {
    approved = { email: "founder@mail.uc.edu", school: "mail.uc.edu" };
    const user = { id: ucAdvisor.userId, email: "founder@mail.uc.edu", school: "mail.uc.edu" } as User;
    await expect(requireFeedbackAdvisor(user)).resolves.toMatchObject({ school: { id: UC } });
  });
});
