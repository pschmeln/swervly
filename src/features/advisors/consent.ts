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

/** The scope students agree to in the v5 terms. */
export const ADVISOR_SCOPE = "All fields, except the author of anonymous co-op feedback and service feedback.";
