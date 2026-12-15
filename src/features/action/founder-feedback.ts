/**
 * Founder list of service feedback. Callers check isFounderEmail before this runs.
 * Advisors never import this module.
 */
import { db } from "@/db";
import { actionPlans, serviceFeedback } from "@/db/schema";

export type FeedbackFilters = {
  occupationId?: string;
  from?: string;
  to?: string;
};

export type FeedbackOccupation = {
  id: string;
  title: string;
};

export type FeedbackRow = {
  id: string;
  rating: number;
  worked: string;
  change: string;
  occupation: string;
  occupationId: string | null;
  date: string;
  okToContact: boolean;
};

export type FounderFeedbackReport = {
  average: number | null;
  occupations: FeedbackOccupation[];
  rows: FeedbackRow[];
};

function day(value: Date): string {
  return value.toISOString().slice(0, 10);
}

function inRange(created: Date, filters: FeedbackFilters): boolean {
  const key = day(created);
  if (filters.from && key < filters.from) return false;
  if (filters.to && key > filters.to) return false;
  return true;
}

function average(ratings: readonly number[]): number | null {
  if (ratings.length === 0) return null;
  const sum = ratings.reduce((total, rating) => total + rating, 0);
  return Math.round((sum / ratings.length) * 10) / 10;
}

export async function listFounderFeedback(filters: FeedbackFilters): Promise<FounderFeedbackReport> {
  const [feedbackRows, planRows] = await Promise.all([
    db
      .select({
        id: serviceFeedback.id,
        planId: serviceFeedback.planId,
        rating: serviceFeedback.rating,
        worked: serviceFeedback.worked,
        change: serviceFeedback.change,
        okToContact: serviceFeedback.okToContact,
        createdAt: serviceFeedback.createdAt,
      })
      .from(serviceFeedback),
    db
      .select({
        id: actionPlans.id,
        occupationId: actionPlans.occupationId,
        goalTitle: actionPlans.goalTitle,
      })
      .from(actionPlans),
  ]);
  const plans = new Map(planRows.map((plan) => [plan.id, plan]));
  const occupations = new Map<string, string>();
  const rows: FeedbackRow[] = [];
  for (const row of feedbackRows) {
    const plan = row.planId ? plans.get(row.planId) : undefined;
    const occupationId = plan?.occupationId ?? null;
    const occupation = plan?.goalTitle?.trim() || "Unknown";
    if (occupationId) occupations.set(occupationId, occupation);
    if (!(row.createdAt instanceof Date) || !inRange(row.createdAt, filters)) continue;
    if (filters.occupationId && occupationId !== filters.occupationId) continue;
    rows.push({
      id: row.id,
      rating: row.rating,
      worked: row.worked ?? "",
      change: row.change ?? "",
      occupation,
      occupationId,
      date: day(row.createdAt),
      okToContact: row.okToContact,
    });
  }
  rows.sort((left, right) => right.date.localeCompare(left.date) || left.id.localeCompare(right.id));
  return {
    average: average(rows.map((row) => row.rating)),
    occupations: [...occupations.entries()]
      .map(([id, title]) => ({ id, title }))
      .sort((left, right) => left.title.localeCompare(right.title)),
    rows,
  };
}

function csvCell(value: string): string {
  const safe = /^[=+\-@]/.test(value) ? `'${value}` : value;
  if (/[",\n\r]/.test(safe)) return `"${safe.replace(/"/g, '""')}"`;
  return safe;
}

export function feedbackCsv(report: FounderFeedbackReport): string {
  const lines = ["rating,worked,change,occupation,date,okToContact"];
  for (const row of report.rows) {
    lines.push(
      [
        String(row.rating),
        csvCell(row.worked),
        csvCell(row.change),
        csvCell(row.occupation),
        row.date,
        row.okToContact ? "yes" : "no",
      ].join(","),
    );
  }
  return `${lines.join("\n")}\n`;
}
