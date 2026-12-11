/**
 * What advisors may see (privacy version 5, P3). Plain module: Settings, the advisor detail page
 * and the view log use it.
 *
 * Since v5 there is no student opt-in: the terms say advisors may be given access to every field
 * except the two that ADVISOR_SCOPE names (full access ships behind ADVISOR_FULL_ACCESS in P5). Until P5, the
 * detail page still shows only ADVISOR_FIELDS to advisors with a grant from the old opt-in, so
 * ADVISOR_CONSENT_VERSION stays 1: raising it would cut off those grants. The field ids are what
 * advisor_view_log records.
 */
export const ADVISOR_CONSENT_VERSION = 1;

export const ADVISOR_FIELDS = [
  { id: "profile", label: "Profile basics: your email, major, year and goal" },
  { id: "archetype", label: "Your work-style card: its name, description and top 3 traits" },
  { id: "direction", label: "Your chosen direction from the career map" },
  { id: "coops", label: "Your co-op history: companies, roles, terms and whether you'd go back" },
  { id: "ratings", label: "Your review ratings, plus any written notes you already chose to share" },
] as const;

export type AdvisorFieldId = (typeof ADVISOR_FIELDS)[number]["id"];
export const ADVISOR_FIELD_IDS: readonly AdvisorFieldId[] = ADVISOR_FIELDS.map((field) => field.id);

/**
 * View-log field ids for full access (P5). The full view adds three sections from the Action read
 * layer; "list" is a student's email appearing in an advisor's whole-school list (logged at most
 * once a day per advisor and student). Labels are what the student reads in Settings.
 */
export const FULL_VIEW_EXTRA_FIELDS = [
  { id: "skills", label: "Your skill ratings and gaps" },
  { id: "projects", label: "Your projects, weekly progress and resume bullets" },
  { id: "project_chat", label: "Your chats with the project helper" },
] as const;

export const LIST_FIELD = { id: "list", label: "Your email in an advisor's student list" } as const;

export type ViewLogFieldId = AdvisorFieldId | (typeof FULL_VIEW_EXTRA_FIELDS)[number]["id"] | typeof LIST_FIELD.id;

/** What a full view shows and logs: the original fields plus the Action sections. */
export const FULL_VIEW_FIELD_IDS: readonly ViewLogFieldId[] = [...ADVISOR_FIELD_IDS, ...FULL_VIEW_EXTRA_FIELDS.map((field) => field.id)];

/** Short Settings labels for every id the view log can hold. */
export const VIEW_LOG_LABELS: ReadonlyMap<string, string> = new Map<string, string>([
  ...ADVISOR_FIELDS.map((field): [string, string] => [field.id, field.label.split(":")[0]!]),
  ...FULL_VIEW_EXTRA_FIELDS.map((field): [string, string] => [field.id, field.label]),
  [LIST_FIELD.id, LIST_FIELD.label],
]);

/** The scope students agree to in the v5 terms. */
export const ADVISOR_SCOPE = "All fields, except the author of anonymous co-op feedback and service feedback.";
