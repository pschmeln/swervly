/**
 * Copy for anonymous co-op feedback (P4, L7, D3). Wording about anonymity is user-facing privacy
 * copy: change it only with a founder's yes, and keep it in step with /privacy and /terms.
 */

/** A school's co-op office, by the sign-in email domain of the student. */
export type CoopOffice = { url: string; label: string };

export const UC_COOP_OFFICE_URL = "https://www.uc.edu/careereducation/about.html";

const COOP_OFFICES: Record<string, CoopOffice> = {
  "mail.uc.edu": { url: UC_COOP_OFFICE_URL, label: "UC's co-op office (Experience-Based Learning and Career Education)" },
  "uc.edu": { url: UC_COOP_OFFICE_URL, label: "UC's co-op office (Experience-Based Learning and Career Education)" },
};

/** The co-op office for a sign-in domain, or null: then the form names "your school's co-op office" with no link. */
export function coopOfficeFor(domain: string | null): CoopOffice | null {
  if (!domain) return null;
  return COOP_OFFICES[domain.toLowerCase()] ?? null;
}

export const FORM_WARNING_START = "Your advisor won't see your name unless you tick the box. Details you write could still identify you. For urgent or safety issues, contact";
export const FORM_WARNING_FALLBACK_OFFICE = "your school's co-op office";
export const FORM_WARNING_END = "or your co-op adviser directly. In an emergency, call 911.";

export const RELEASE_NOTE =
  "Anonymous feedback reaches advisors in weekly batches, and only once at least three students have sent feedback about the same employer. Feedback with your name shows right away.";

export const SHOW_NAME_LABEL = "Show my name (my school email) to my advisor";

/** "Show my name" can't be unticked: the 409 when a student tries. */
export const NAME_ALREADY_SHOWN = "Delete it and send a new one.";
/** Shown where the box would be, in the edit form of an item with the name shown. */
export const NAME_STAYS = "Your name stays on this feedback.";

/** Advisors and founders can't send feedback (their items could fill a batch around one student). */
export const ADVISORS_CANT_SEND = "Advisors and Swervly founders can't send co-op feedback.";

export const HIDDEN_BY_ADVISOR = "Hidden by an advisor";

/** An anonymous item sent before the latest weekly release: its text and category are locked. */
export const ALREADY_RELEASED = "Locked after the weekly release: delete it and send a new one to change it.";

export const NO_SCHOOL_MESSAGE = "Your school isn't set up on Swervly yet, so there's no advisor to send feedback to.";

export const CATEGORY_LABELS = {
  workload: "Workload",
  mentorship: "Mentorship",
  safety: "Safety",
  pay: "Pay",
  culture: "Culture",
  other: "Other",
} as const;

export const ADVISOR_FEEDBACK_INTRO =
  "What students said about their co-ops. Anonymous feedback appears in weekly batches, only for employers at least three students have sent feedback about, and never says who wrote it. Dates show only as \"Last 12 months\" or \"Older\". Feedback a student chose to sign shows their school email.";

export function waitingLine(count: number): string {
  return `Feedback for ${count} ${count === 1 ? "employer" : "employers"} is waiting for more responses.`;
}
