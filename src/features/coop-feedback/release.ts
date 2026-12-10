import { normalizeEmployerName } from "@/features/review/normalize";
import { COOP_FEEDBACK_CATEGORIES, type CoopFeedbackCategory } from "./schemas";

/**
 * What advisors may see of anonymous co-op feedback (P4, L7, D3, R1). Pure code, so every rule is
 * tested without a database:
 *
 * - Anonymous items of one employer show only once at least ANON_THRESHOLD different students
 *   have sent visible anonymous feedback about it. Signed items don't count toward that.
 * - They are released in weekly batches: at each Monday 00:00 UTC, the waiting items sent before it
 *   go out together, and a later batch goes out only when it holds items from at least
 *   BATCH_MIN_AUTHORS different students. So a single new item never appears on its own, and the
 *   moment of a release says nothing about when anyone wrote.
 * - Dates show only as "Last 12 months" or "Older", counted from the start of the item's month, so
 *   the change from one to the other can't reveal the day.
 * - Items are ordered by category, then by their random id, never by time.
 * - The output carries no author id, author key or timestamp. Signed items carry the school email.
 */

export const ANON_THRESHOLD = 3;
export const BATCH_MIN_AUTHORS = 2;

const DAY_MS = 86_400_000;
const WEEK_MS = 7 * DAY_MS;

/** One visible row of the advisor's school, as the advisor query returns it. */
export type AdvisorFeedbackRow = {
  id: string;
  employerId: string | null;
  /** The employer's current name when it's in the list, else null. */
  employerListName: string | null;
  /** The snapshot taken when the item was sent. */
  employerName: string | null;
  category: string;
  body: string;
  showName: boolean;
  createdAt: Date;
  /** Opaque and different on every request: only for counting different students. Never returned. */
  authorKey: string;
  /** The author's school email, only when showName is true. */
  email: string | null;
};

export type DateBucket = "last_12_months" | "older";

export type AdvisorFeedbackItem = {
  id: string;
  category: CoopFeedbackCategory;
  body: string;
  when: DateBucket;
  /** Present only on items the student chose to sign. */
  email?: string;
};

export type AdvisorFeedbackGroup = { employerName: string; items: AdvisorFeedbackItem[] };

export type AdvisorFeedbackView = {
  groups: AdvisorFeedbackGroup[];
  /** Employers with anonymous feedback sent before the latest release that isn't shown yet. */
  waitingEmployers: number;
};

/** The most recent Monday 00:00 UTC at or before `now`: the latest weekly release. */
export function latestRelease(now: Date): Date {
  const day = Math.floor(now.getTime() / DAY_MS) * DAY_MS;
  const weekday = new Date(day).getUTCDay(); // 0 = Sunday
  const sinceMonday = (weekday + 6) % 7;
  return new Date(day - sinceMonday * DAY_MS);
}

/** The first release strictly after `at`: items sent at `at` wait for it. */
function nextRelease(at: Date): Date {
  return new Date(latestRelease(at).getTime() + WEEK_MS);
}

/** "Last 12 months" until 12 months after the start of the item's month (UTC), then "Older". */
export function dateBucket(createdAt: Date, now: Date): DateBucket {
  const flip = Date.UTC(createdAt.getUTCFullYear(), createdAt.getUTCMonth() + 12, 1);
  return now.getTime() < flip ? "last_12_months" : "older";
}

function groupKey(row: AdvisorFeedbackRow): string {
  if (row.employerId) return `id:${row.employerId}`;
  return `name:${normalizeEmployerName(row.employerName ?? "")}`;
}

function distinctAuthors(rows: readonly AdvisorFeedbackRow[]): number {
  return new Set(rows.map((row) => row.authorKey)).size;
}

/**
 * The anonymous items of one employer that advisors may see now. Replays the weekly releases from
 * the first one that could include anything, so the result depends only on the rows and `now`.
 */
export function releasedAnonymous(rows: readonly AdvisorFeedbackRow[], now: Date): AdvisorFeedbackRow[] {
  const cutoff = latestRelease(now).getTime();
  const eligible = rows.filter((row) => !row.showName && row.createdAt.getTime() < cutoff);
  if (eligible.length === 0) return [];
  const first = Math.min(...eligible.map((row) => nextRelease(row.createdAt).getTime()));
  const released = new Set<string>();
  for (let release = first; release <= cutoff; release += WEEK_MS) {
    const waiting = eligible.filter((row) => !released.has(row.id) && row.createdAt.getTime() < release);
    if (waiting.length === 0) continue;
    const needed = released.size === 0 ? ANON_THRESHOLD : BATCH_MIN_AUTHORS;
    if (distinctAuthors(waiting) >= needed) for (const row of waiting) released.add(row.id);
  }
  const out = eligible.filter((row) => released.has(row.id));
  // A deleted or hidden item can bring a released set below the threshold: then nothing shows.
  return distinctAuthors(out) >= ANON_THRESHOLD ? out : [];
}

function isCategory(value: string): value is CoopFeedbackCategory {
  return (COOP_FEEDBACK_CATEGORIES as readonly string[]).includes(value);
}

function compareItems(left: AdvisorFeedbackItem, right: AdvisorFeedbackItem): number {
  const byCategory = COOP_FEEDBACK_CATEGORIES.indexOf(left.category) - COOP_FEEDBACK_CATEGORIES.indexOf(right.category);
  if (byCategory !== 0) return byCategory;
  return left.id < right.id ? -1 : left.id > right.id ? 1 : 0;
}

/** Everything the advisor page (and later the stats and chatbot tools) may show. */
export function buildAdvisorFeedback(rows: readonly AdvisorFeedbackRow[], now: Date): AdvisorFeedbackView {
  const byEmployer = new Map<string, AdvisorFeedbackRow[]>();
  for (const row of rows) {
    const key = groupKey(row);
    const list = byEmployer.get(key);
    if (list) list.push(row);
    else byEmployer.set(key, [row]);
  }

  const cutoff = latestRelease(now).getTime();
  const groups: AdvisorFeedbackGroup[] = [];
  let waitingEmployers = 0;
  for (const list of byEmployer.values()) {
    const signed = list.filter((row) => row.showName && row.email);
    const anonymous = releasedAnonymous(list, now);
    if (anonymous.length === 0 && list.some((row) => !row.showName && row.createdAt.getTime() < cutoff)) waitingEmployers += 1;

    const items: AdvisorFeedbackItem[] = [];
    for (const row of [...signed, ...anonymous]) {
      if (!isCategory(row.category)) continue;
      const item: AdvisorFeedbackItem = { id: row.id, category: row.category, body: row.body, when: dateBucket(row.createdAt, now) };
      if (row.showName && row.email) item.email = row.email;
      items.push(item);
    }
    if (items.length === 0) continue;
    items.sort(compareItems);
    const named = list.find((row) => row.employerListName)?.employerListName;
    groups.push({ employerName: named ?? list.find((row) => row.employerName)?.employerName ?? "Employer", items });
  }
  groups.sort((left, right) => left.employerName.localeCompare(right.employerName));
  return { groups, waitingEmployers };
}

/**
 * The anonymous items advisors can see right now, out of one school's visible rows. The student
 * side uses it to lock released items: their text and category can't change after advisors saw it.
 */
export function releasedAnonymousIds(rows: readonly AdvisorFeedbackRow[], now: Date): Set<string> {
  const byEmployer = new Map<string, AdvisorFeedbackRow[]>();
  for (const row of rows) {
    const key = groupKey(row);
    const list = byEmployer.get(key);
    if (list) list.push(row);
    else byEmployer.set(key, [row]);
  }
  const ids = new Set<string>();
  for (const list of byEmployer.values()) for (const row of releasedAnonymous(list, now)) ids.add(row.id);
  return ids;
}

/** True when the advisor can see this item right now (the hide check). */
export function isVisibleToAdvisor(view: AdvisorFeedbackView, id: string): boolean {
  return view.groups.some((group) => group.items.some((item) => item.id === id));
}
