import { isValidElement, type ReactNode } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { User } from "@/db/schema";

/**
 * P5: the advisor student page's server output for a full-access founder never carries the
 * student's pay or a review note they didn't share. Not in the HTML, and not in any prop passed
 * to any component (the props of client components are what the RSC payload sends).
 *
 * The database answers EVERY column a query selects from a full fake row that includes pay_hourly
 * and the unshared note, so if the code ever selected them, they would reach the page.
 */

const PAY = "27.35";
const NOTE = "ZZ-UNSHARED-NOTE-P5: this note must not appear on the advisor page.";
const FOUNDER_EMAIL = "zz-founder@uc.edu";
const UC = "00000000-0000-4000-8000-f00000000001";
const ANN = "00000000-0000-4000-8000-f000000000a1";

/** Ann's whole account, keyed by "table.column" and by bare column. */
const ROW: Record<string, unknown> = {
  // users
  "users.email": "zz-fake-p5-ann@mail.uc.edu",
  email: "zz-fake-p5-ann@mail.uc.edu",
  major: "Mechanical Engineering",
  major_source: "catalog",
  custom_major_text: null,
  year: 3,
  // profiles
  goal: "industry",
  // assessments
  instrument: "mini_ipip_20",
  scored: { extraversion: 12, agreeableness: 16, conscientiousness: 20, neuroticism: 8, openness: 20 },
  // rotations + employers + reviews
  "employers.name": "ZZ Fake P5 Co",
  role_title: "Design Co-op",
  role_type: "design",
  term_season: "fall",
  term_year: 2026,
  rotation_number: 1,
  pay_hourly: PAY,
  would_return: "yes",
  enjoyment: 4,
  learning: 5,
  mentorship: 3,
  clarity_gained: 4,
  free_text: NOTE,
  share_free_text: false,
  // advisor account + school
  display_name: "Zz Founder",
  "schools.id": UC,
  "schools.name": "University of Cincinnati",
};

const captured: string[] = [];

/** The selected columns, in order, as "table.column" or "column". */
function selectedColumns(sql: string): string[] {
  const list = sql.slice("select ".length, sql.indexOf(" from "));
  return list.split(", ").map((part) => {
    const names = [...part.matchAll(/"([^"]+)"/g)].map((match) => match[1]!);
    return names.length >= 2 ? `${names[names.length - 2]}.${names[names.length - 1]}` : (names[0] ?? part);
  });
}

function answer(sql: string): unknown[] {
  if (!sql.startsWith("select ")) return [];
  if (sql.includes('from "career_atlas_marks"')) return [];
  if (sql.includes('from "advisor_grants"') || sql.includes('from "advisor_roster"')) return [];
  // This student has no project. Do not fill action columns from the co-op row: that row holds pay
  // and the unshared note. Captured SQL is still checked for pay_hourly.
  if (
    /from "(action_plans|action_tasks|action_skills|occupation_skills|student_skills|project_chat_messages|project_checkins|service_feedback)"/.test(
      sql,
    )
  ) {
    return [];
  }
  return [
    selectedColumns(sql).map((column) => {
      if (column in ROW) return ROW[column];
      const bare = column.split(".").pop()!;
      if (bare in ROW) return ROW[bare];
      throw new Error(`test row has no value for ${column}`);
    }),
  ];
}

vi.mock("@/db", async () => {
  const { drizzle } = await import("drizzle-orm/pg-proxy");
  const db = drizzle(async (sql) => {
    captured.push(sql);
    return { rows: answer(sql) };
  });
  return {
    db: Object.assign(db, {
      batch: async (queries: readonly PromiseLike<unknown>[]) => {
        const out: unknown[] = [];
        for (const query of queries) out.push(await query);
        return out;
      },
    }),
  };
});
vi.mock("next/navigation", () => ({
  redirect: (url: string): never => {
    throw new Error(`NEXT_REDIRECT:${url}`);
  },
  notFound: (): never => {
    throw new Error("NEXT_NOT_FOUND");
  },
}));
const founder = {
  id: "00000000-0000-4000-8000-0000000000ad",
  email: FOUNDER_EMAIL,
  school: "uc.edu",
  privacyPolicyVersion: 5,
  consentPrivacyAt: new Date("2026-12-01T00:00:00.000Z"),
} as User;
vi.mock("@/lib/auth", () => ({ requireUser: async () => founder }));

const { default: AdvisorStudentPage } = await import("@/app/(app)/advisors/students/[id]/page");

/**
 * Every prop of every element in the tree, as JSON, plus every text child. Function components are called to reach what
 * they render (server components); a component that can't be called outside React (a client
 * component with hooks) still has its props recorded, which is what the RSC payload carries.
 */
async function allProps(node: ReactNode, out: string[] = []): Promise<string[]> {
  if (Array.isArray(node)) {
    for (const child of node) await allProps(child, out);
    return out;
  }
  if (typeof node === "string" || typeof node === "number") {
    out.push(String(node));
    return out;
  }
  if (!isValidElement(node)) return out;
  const { children, ...rest } = node.props as Record<string, unknown> & { children?: ReactNode };
  out.push(JSON.stringify(rest, (_key, value: unknown) => (typeof value === "function" ? undefined : value)));
  if (typeof node.type === "function") {
    try {
      const rendered = await (node.type as (props: unknown) => ReactNode | Promise<ReactNode>)(node.props);
      await allProps(rendered, out);
      return out;
    } catch {
      // A client component: its props are recorded above; walk the children it was given.
    }
  }
  await allProps(children, out);
  return out;
}

beforeEach(() => {
  captured.length = 0;
  ROW.share_free_text = false;
  process.env.FOUNDER_EMAILS = FOUNDER_EMAIL;
});
afterEach(() => {
  delete process.env.FOUNDER_EMAILS;
});

describe("advisor student page, full-access founder", () => {
  it("shows the full view, and never the student's pay or an unshared note: not in the HTML, not in any prop", async () => {
    const tree = await AdvisorStudentPage({ params: Promise.resolve({ id: ANN }) });
    const html = renderToStaticMarkup(tree);
    const props = (await allProps(tree)).join("\n");

    // It is the full view of Ann, with her named co-op review.
    expect(html).toContain("zz-fake-p5-ann@mail.uc.edu");
    expect(html).toContain("ZZ Fake P5 Co");
    expect(html).toContain("Mechanical Engineering");
    expect(html).toContain("Skill ratings and gaps");
    expect(props).toContain("Design Co-op");

    for (const output of [html, props]) {
      expect(output).not.toContain(PAY);
      expect(output).not.toContain("ZZ-UNSHARED-NOTE-P5");
    }
  });

  it("the check can fail: a note the student marked as shared DOES appear, in the HTML and in the text blob", async () => {
    ROW.share_free_text = true;
    const tree = await AdvisorStudentPage({ params: Promise.resolve({ id: ANN }) });
    expect(renderToStaticMarkup(tree)).toContain("ZZ-UNSHARED-NOTE-P5");
    expect((await allProps(tree)).join("\n")).toContain("ZZ-UNSHARED-NOTE-P5");
  });

  it("the queries behind it never select pay", async () => {
    await AdvisorStudentPage({ params: Promise.resolve({ id: ANN }) });
    expect(captured.some((sql) => sql.startsWith('insert into "advisor_view_log"'))).toBe(true);
    for (const sql of captured) expect(sql).not.toContain("pay_hourly");
  });
});
