import { describe, expect, it } from "vitest";

import {
  ANON_THRESHOLD,
  BATCH_MIN_AUTHORS,
  buildAdvisorFeedback,
  groupLabel,
  dateBucket,
  latestRelease,
  releasedAnonymous,
  type AdvisorFeedbackRow,
} from "@/features/coop-feedback/release";

// Monday 2026-12-07 00:00 UTC is a release. "Now" is the Wednesday after it.
const MONDAY = new Date("2026-12-07T00:00:00.000Z");
const NOW = new Date("2026-12-09T12:00:00.000Z");
const DAY = 86_400_000;
const WEEK = 7 * DAY;
const EMPLOYER = "e0000000-0000-4000-8000-000000000001";

let counter = 0;
function row(author: string, createdAt: Date, extra: Partial<AdvisorFeedbackRow> = {}): AdvisorFeedbackRow {
  counter += 1;
  return {
    id: `f0000000-0000-4000-8000-${String(counter).padStart(12, "0")}`,
    employerId: EMPLOYER,
    employerListName: "Medtronic",
    employerName: "Medtronic",
    category: "workload",
    body: `Feedback ${counter}`,
    showName: false,
    createdAt,
    authorKey: `key-${author}`,
    email: null,
    ...extra,
  };
}

const daysBefore = (date: Date, days: number) => new Date(date.getTime() - days * DAY);
const shownIds = (rows: AdvisorFeedbackRow[], now: Date) =>
  buildAdvisorFeedback(rows, now).groups.flatMap((group) => group.items.map((item) => item.id)).sort();

describe("weekly release times", () => {
  it("the latest release is the most recent Monday 00:00 UTC", () => {
    expect(latestRelease(NOW)).toEqual(MONDAY);
    expect(latestRelease(MONDAY)).toEqual(MONDAY);
    expect(latestRelease(new Date(MONDAY.getTime() - 1))).toEqual(new Date(MONDAY.getTime() - WEEK));
  });
});

describe("the 3-student threshold", () => {
  it("anonymous items from 3 different students, sent before the release, show", () => {
    const rows = ["a", "b", "c"].map((author) => row(author, daysBefore(MONDAY, 3)));
    expect(shownIds(rows, NOW)).toEqual(rows.map((r) => r.id).sort());
  });

  it("an employer with 2 different anonymous authors shows no items, only the waiting count", () => {
    const rows = [row("a", daysBefore(MONDAY, 3)), row("a", daysBefore(MONDAY, 2)), row("b", daysBefore(MONDAY, 1))];
    const view = buildAdvisorFeedback(rows, NOW);
    expect(view.groups).toEqual([]);
    expect(view.waitingEmployers).toBe(1);
  });

  it("3 items from one student don't pass", () => {
    const rows = [1, 2, 3].map((days) => row("a", daysBefore(MONDAY, days)));
    expect(releasedAnonymous(rows, NOW)).toEqual([]);
  });

  it("signed items show right away with the email, and don't count toward the threshold", () => {
    const signed = row("c", daysBefore(NOW, 0), { showName: true, email: "c.student@mail.uc.edu" });
    const rows = [row("a", daysBefore(MONDAY, 3)), row("b", daysBefore(MONDAY, 3)), signed];
    const view = buildAdvisorFeedback(rows, NOW);
    expect(view.groups).toHaveLength(1);
    expect(view.groups[0].items).toEqual([{ id: signed.id, category: "workload", body: signed.body, when: "last_12_months", email: "c.student@mail.uc.edu" }]);
    expect(view.waitingEmployers).toBe(1);
  });

  it("when a deletion or hide brings released items below 3 students, none show", () => {
    const rows = ["a", "b", "c"].map((author) => row(author, daysBefore(MONDAY, 3)));
    expect(shownIds(rows.slice(0, 2), NOW)).toEqual([]);
  });

  it("a visible group goes back to 'waiting' when deletes or hides leave fewer than 3 students", () => {
    const rows = ["a", "b", "c", "c"].map((author) => row(author, daysBefore(MONDAY, 10)));
    const shown = buildAdvisorFeedback(rows, NOW);
    expect(shown.groups[0].items).toHaveLength(4);
    expect(shown.waitingEmployers).toBe(0);
    // Student c deletes one of two items: still 3 students, still shown.
    expect(buildAdvisorFeedback(rows.slice(0, 3), NOW).groups[0].items).toHaveLength(3);
    // Student a's item is deleted or hidden: 2 students left, so nothing shows and it waits again.
    const after = buildAdvisorFeedback(rows.slice(1), NOW);
    expect(after.groups).toEqual([]);
    expect(after.waitingEmployers).toBe(1);
  });

  it("'other' employers with no id group by their cleaned-up name", () => {
    const rows = [
      row("a", daysBefore(MONDAY, 3), { employerId: null, employerListName: null, employerName: "Tiny Robotics LLC" }),
      row("b", daysBefore(MONDAY, 3), { employerId: null, employerListName: null, employerName: "tiny robotics" }),
      row("c", daysBefore(MONDAY, 3), { employerId: null, employerListName: null, employerName: "TINY ROBOTICS, Inc." }),
    ];
    const view = buildAdvisorFeedback(rows, NOW);
    expect(view.groups).toHaveLength(1);
    expect(view.groups[0].items).toHaveLength(3);
  });
});

describe("the group's name (m4)", () => {
  it("is the employer list's name when there is one, whatever students typed", () => {
    const rows = [row("a", daysBefore(MONDAY, 3), { employerName: "medtronic inc (my spelling)" })];
    expect(groupLabel(rows)).toBe("Medtronic");
  });

  it("is a title-case form of the cleaned-up name otherwise, never one student's spelling", () => {
    const spellings = ["TINY robotics, LLC", "tiny Robotics", "Tiny Robotics Inc."];
    const rows = spellings.map((name, index) =>
      row(`s${index}`, daysBefore(MONDAY, 10), { employerId: null, employerListName: null, employerName: name }),
    );
    for (const order of [rows, [...rows].reverse(), [rows[1], rows[2], rows[0]]]) {
      const view = buildAdvisorFeedback(order, NOW);
      expect(view.groups.map((group) => group.employerName)).toEqual(["Tiny Robotics"]);
    }
    for (const name of spellings) expect(JSON.stringify(buildAdvisorFeedback(rows, NOW))).not.toContain(name);
  });

  it("a waiting row's spelling never shows, even when a signed item makes the group visible", () => {
    const waiting = row("a", daysBefore(MONDAY, 3), { employerId: null, employerListName: null, employerName: "ACME widgets!!" });
    const signed = row("b", daysBefore(MONDAY, 3), { employerId: null, employerListName: null, employerName: "Acme Widgets", showName: true, email: "b@mail.uc.edu" });
    const view = buildAdvisorFeedback([waiting, signed], NOW);
    expect(view.groups.map((group) => group.employerName)).toEqual(["Acme Widgets"]);
    expect(JSON.stringify(view)).not.toContain("ACME widgets!!");
  });
});

describe("weekly batch release", () => {
  it("items sent after the latest Monday wait for the next release, even with 3 students", () => {
    const rows = ["a", "b", "c"].map((author) => row(author, new Date(MONDAY.getTime() + 60_000)));
    expect(shownIds(rows, NOW)).toEqual([]);
    expect(buildAdvisorFeedback(rows, NOW).waitingEmployers).toBe(0);
    expect(shownIds(rows, new Date(MONDAY.getTime() + WEEK))).toHaveLength(3);
  });

  it("a single new item never appears on its own, however many weeks pass", () => {
    const first = ["a", "b", "c"].map((author) => row(author, daysBefore(MONDAY, 10)));
    const lone = row("d", daysBefore(MONDAY, 3));
    const rows = [...first, lone];
    for (let week = 0; week < 20; week += 1) {
      expect(shownIds(rows, new Date(NOW.getTime() + week * WEEK))).not.toContain(lone.id);
    }
    // A second student writes: two students are still not a batch.
    const later = new Date(NOW.getTime() + 20 * WEEK);
    const nextMonday = new Date(latestRelease(later).getTime() + WEEK);
    const partner = row("e", later);
    expect(shownIds([...rows, partner], nextMonday)).not.toContain(lone.id);
    // A third student writes in the same week: all three go out together at the next Monday, not before.
    const third = row("f", later);
    const withBoth = [...rows, partner, third];
    expect(shownIds(withBoth, new Date(later.getTime() + DAY))).not.toContain(lone.id);
    const after = shownIds(withBoth, nextMonday);
    expect(after).toEqual(expect.arrayContaining([lone.id, partner.id, third.id]));
  });

  it("every batch needs 3 students, the first and every later one (MAJ2: no 2-student batches)", () => {
    expect(BATCH_MIN_AUTHORS).toBe(ANON_THRESHOLD);
    const first = ["a", "b", "c"].map((author) => row(author, daysBefore(MONDAY, 10)));
    // A victim's lone item plus one more author (say, an advisor's sock-puppet): held.
    const victim = row("victim", daysBefore(MONDAY, 3));
    const puppet = row("puppet", daysBefore(MONDAY, 3));
    expect(shownIds([...first, victim, puppet], NOW)).toEqual(first.map((r) => r.id).sort());
  });

  it("two new items from the same student don't form a batch", () => {
    const first = ["a", "b", "c"].map((author) => row(author, daysBefore(MONDAY, 10)));
    const rows = [...first, row("d", daysBefore(MONDAY, 3)), row("d", daysBefore(MONDAY, 2))];
    expect(shownIds(rows, NOW)).toEqual(first.map((r) => r.id).sort());
  });

  it("random histories: every weekly change adds items from at least 3 students, never fewer", () => {
    let seed = 42;
    const random = () => {
      seed = (seed * 1_103_515_245 + 12_345) % 2_147_483_648;
      return seed / 2_147_483_648;
    };
    const start = new Date("2026-01-05T00:00:00.000Z"); // a Monday
    for (let trial = 0; trial < 200; trial += 1) {
      const rows: AdvisorFeedbackRow[] = [];
      const count = 1 + Math.floor(random() * 12);
      for (let index = 0; index < count; index += 1) {
        rows.push(row(`s${Math.floor(random() * 5)}`, new Date(start.getTime() + Math.floor(random() * 30 * WEEK))));
      }
      let before = new Set<string>();
      for (let week = 0; week <= 32; week += 1) {
        const at = new Date(start.getTime() + week * WEEK + DAY);
        const now = new Set(releasedAnonymous(rows, at).map((r) => r.id));
        const added = rows.filter((r) => now.has(r.id) && !before.has(r.id));
        if (added.length > 0) {
          const authors = new Set(added.map((r) => r.authorKey)).size;
          expect(authors).toBeGreaterThanOrEqual(ANON_THRESHOLD);
        }
        for (const id of before) expect(now.has(id)).toBe(true); // nothing released ever disappears without a deletion
        before = now;
      }
    }
  });
});

describe("dates by month", () => {
  it("'Last 12 months' flips to 'Older' at the start of the month, 12 months after the item's month", () => {
    const item = new Date("2025-12-31T23:59:00.000Z");
    expect(dateBucket(item, new Date("2026-11-30T23:59:59.999Z"))).toBe("last_12_months");
    expect(dateBucket(item, new Date("2026-12-01T00:00:00.000Z"))).toBe("older");
  });

  it("every item from the same month flips at the same moment, so the flip can't reveal the day", () => {
    const firstDay = new Date("2025-12-01T00:00:00.000Z");
    const lastDay = new Date("2025-12-31T23:59:59.000Z");
    for (let hours = 0; hours < 24 * 400; hours += 7) {
      const now = new Date(firstDay.getTime() + hours * 3_600_000);
      expect(dateBucket(firstDay, now)).toBe(dateBucket(lastDay, now));
    }
  });
});

describe("what the advisor output contains", () => {
  it("no author key, author id, timestamp or anonymous author's email anywhere", () => {
    const rows = ["a", "b", "c"].map((author) => row(author, daysBefore(MONDAY, 40)));
    const signed = row("d", daysBefore(NOW, 1), { showName: true, email: "d.student@mail.uc.edu" });
    const text = JSON.stringify(buildAdvisorFeedback([...rows, signed], NOW));
    for (const r of rows) {
      expect(text).not.toContain(r.authorKey);
      expect(text).not.toContain(r.createdAt.toISOString());
    }
    expect(text).not.toMatch(/authorKey|authorUserId|createdAt|updatedAt|\d{4}-\d{2}-\d{2}T/);
    expect(text).toContain("d.student@mail.uc.edu");
    for (const item of buildAdvisorFeedback(rows, NOW).groups[0].items) {
      expect(Object.keys(item).sort()).toEqual(["body", "category", "id", "when"]);
    }
  });

  it("items are ordered by category, then id, never by time", () => {
    const late = row("a", daysBefore(MONDAY, 1), { category: "culture", id: "f0000000-0000-4000-8000-00000000000a" });
    const early = row("b", daysBefore(MONDAY, 90), { category: "culture", id: "f0000000-0000-4000-8000-00000000000b" });
    const safety = row("c", daysBefore(MONDAY, 50), { category: "safety" });
    const items = buildAdvisorFeedback([early, safety, late], NOW).groups[0].items;
    expect(items.map((item) => item.id)).toEqual([safety.id, late.id, early.id]) // categories in list order (safety before culture), then by id;
    const reversed = buildAdvisorFeedback([late, early, safety], NOW).groups[0].items;
    expect(reversed.map((item) => item.id)).toEqual(items.map((item) => item.id));
  });
});
