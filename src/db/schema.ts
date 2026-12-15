import { sql } from "drizzle-orm";
import {
  type AnyPgColumn,
  boolean, check, date, doublePrecision, foreignKey, index, integer, jsonb, numeric, pgTable, primaryKey, smallint, text, timestamp,
  unique, uniqueIndex, uuid, vector,
} from "drizzle-orm/pg-core";

const createdAt = timestamp("created_at", { withTimezone: true }).notNull().defaultNow();
const updatedAt = timestamp("updated_at", { withTimezone: true }).notNull().defaultNow();

export const users = pgTable("users", {
  id: uuid("id").primaryKey().defaultRandom(),
  clerkId: text("clerk_id").notNull().unique(),
  email: text("email").notNull().unique(),
  // Email domain, set when the row is created. profiles.school is what the student types.
  school: text("school"),
  major: text("major"),                       // approved catalog name; null for custom, undecided, or before onboarding
  // catalog | custom | undecided. Null on rows that have not been backfilled.
  majorSource: text("major_source"),
  // Private until a founder approves or merges it. Never a public aggregate key.
  customMajorText: text("custom_major_text"),
  majorSubmissionId: uuid("major_submission_id").references((): AnyPgColumn => majorSubmissions.id, {
    onDelete: "set null",
  }),
  exploringMajors: boolean("exploring_majors").notNull().default(false),
  dismissedCareerRoles: text("dismissed_career_roles").array().notNull().default(sql`'{}'::text[]`),
  interestedCareerRoles: text("interested_career_roles").array().notNull().default(sql`'{}'::text[]`),
  year: integer("year"),                      // 1-5; null until onboarding
  consentPrivacyAt: timestamp("consent_privacy_at", { withTimezone: true }),
  consentDataUseAt: timestamp("consent_data_use_at", { withTimezone: true }),
  // Versioned opt-in for anonymous company aggregates and Direction evidence.
  shareReviewsConsentAt: timestamp("share_reviews_consent_at", { withTimezone: true }),
  shareReviewsConsentVersion: integer("share_reviews_consent_version"),
  // Version of the privacy policy last agreed to (PRIVACY_POLICY_VERSION). Below current: asked again.
  privacyPolicyVersion: integer("privacy_policy_version"),
  // Community rules agreed to (COMMUNITY_TERMS_VERSION). Needed before posting, answering or reporting.
  communityTermsVersion: integer("community_terms_version"),
  communityTermsAt: timestamp("community_terms_at", { withTimezone: true }),
  onboardedAt: timestamp("onboarded_at", { withTimezone: true }),
  source: text("source").notNull().default("early"),   // 'early' | 'launch'
  invitedByUserId: uuid("invited_by_user_id").references((): AnyPgColumn => users.id, { onDelete: "set null" }),
  // Invite links use this, never users.id. Migration 0012 backfills existing rows.
  referralCode: text("referral_code").notNull().default(sql`md5(gen_random_uuid()::text)`).unique(),
  shareFreeTextDefault: boolean("share_free_text_default").notNull().default(false),
  createdAt,
  updatedAt,
}, (t) => [
  check("users_year_range", sql`${t.year} is null or ${t.year} between 1 and 5`),
  check(
    "users_major_source",
    sql`${t.majorSource} is null or ${t.majorSource} in ('catalog', 'custom', 'undecided')`,
  ),
]);

export const profiles = pgTable("profiles", {
  userId: uuid("user_id").primaryKey().references(() => users.id, { onDelete: "cascade" }),
  school: text("school"),                                     // self-reported; null until onboarding saves it
  goal: text("goal").notNull(),                               // 'industry' | 'grad_school' | 'undecided'
  goalNotes: text("goal_notes"),
  constraintsNotes: text("constraints_notes"),
  // Home city: a Census place (src/content/places). Label and point copied from the place on save.
  homePlaceGeoid: text("home_place_geoid"),
  homeLabel: text("home_label"),
  homeLat: doublePrecision("home_lat"),
  homeLng: doublePrecision("home_lng"),
  radiusMiles: integer("radius_miles"),                       // 25 | 50 | 100 | 250
  openToAnywhere: boolean("open_to_anywhere").notNull().default(false),
  openToRemote: boolean("open_to_remote").notNull().default(false),
  // Up to 3 of mentorship, learning, enjoyment, clarity, pay, would_return (collected from PR 3.5).
  priorities: text("priorities").array().notNull().default(sql`'{}'::text[]`),
  profileVector: vector("profile_vector", { dimensions: 20 }),// 20 Mini-IPIP item answers, in content order
  vectorVersion: integer("vector_version"),
  createdAt,
  updatedAt,
}, (t) => [
  check("profiles_radius_miles", sql`${t.radiusMiles} is null or ${t.radiusMiles} in (25, 50, 100, 250)`),
  check(
    "profiles_home_complete",
    sql`(${t.homePlaceGeoid} is null and ${t.homeLabel} is null and ${t.homeLat} is null and ${t.homeLng} is null) or (${t.homePlaceGeoid} is not null and ${t.homeLabel} is not null and ${t.homeLat} is not null and ${t.homeLng} is not null)`,
  ),
  check(
    "profiles_priorities",
    sql`cardinality(${t.priorities}) <= 3 and ${t.priorities} <@ array['mentorship', 'learning', 'enjoyment', 'clarity', 'pay', 'would_return']::text[]`,
  ),
]);

export const assessments = pgTable("assessments", {
  id: uuid("id").primaryKey().defaultRandom(),
  userId: uuid("user_id").notNull().references(() => users.id, { onDelete: "cascade" }),
  instrument: text("instrument").notNull(),          // 'mini_ipip_20' (older rows may say onet_mini_ip_30)
  rawAnswers: jsonb("raw_answers").$type<Record<string, number>>().notNull(),
  scored: jsonb("scored").$type<Record<string, number>>().notNull(),
  takenAt: timestamp("taken_at", { withTimezone: true }).notNull().defaultNow(),
}, (t) => [
  index("assessments_user_taken_idx").on(t.userId, t.takenAt),
]);

export const employers = pgTable("employers", {
  id: uuid("id").primaryKey().defaultRandom(),
  name: text("name").notNull(),                       // canonical display name
  normalizedName: text("normalized_name").notNull(),  // normalizeEmployerName(name)
  aliases: text("aliases").array().notNull().default(sql`'{}'::text[]`),
  industry: text("industry"),
  city: text("city"),
  status: text("status").notNull().default("pending"),// 'approved' | 'pending' | 'rejected'
  createdByUserId: uuid("created_by_user_id").references(() => users.id, { onDelete: "set null" }),
  createdAt,
}, (t) => [
  uniqueIndex("employers_normalized_name_uq").on(t.normalizedName),
]);

export const rotations = pgTable("rotations", {
  id: uuid("id").primaryKey().defaultRandom(),
  userId: uuid("user_id").notNull().references(() => users.id, { onDelete: "cascade" }),
  employerId: uuid("employer_id").notNull().references(() => employers.id, { onDelete: "restrict" }),
  roleTitle: text("role_title").notNull(),
  roleType: text("role_type").notNull(),              // one of ROLE_TYPE_VALUES in src/features/review/roles.ts
  termSeason: text("term_season").notNull(),          // 'spring' | 'summer' | 'fall'
  termYear: integer("term_year").notNull(),
  rotationNumber: integer("rotation_number").notNull(),
  payHourly: numeric("pay_hourly", { precision: 6, scale: 2 }),  // optional
  wouldReturn: text("would_return").notNull(),        // 'yes' | 'maybe' | 'no' — "Would you go back?"
  // Optional: where the co-op was, a Census place. Private to the student for now.
  workPlaceGeoid: text("work_place_geoid"),
  workLabel: text("work_label"),
  source: text("source").notNull().default("early"),
  createdAt,
  updatedAt,
}, (t) => [
  uniqueIndex("rotations_user_number_uq").on(t.userId, t.rotationNumber),
  index("rotations_employer_idx").on(t.employerId),
  check("rotations_number_range", sql`${t.rotationNumber} between 1 and 8`),
  check("rotations_would_return", sql`${t.wouldReturn} in ('yes', 'maybe', 'no')`),
  check("rotations_work_place_complete", sql`(${t.workPlaceGeoid} is null) = (${t.workLabel} is null)`),
  check(
    "rotations_role_type",
    sql`${t.roleType} in ('design', 'test_validation', 'manufacturing_process', 'software', 'data_analytics', 'research', 'field_site', 'business_operations', 'finance', 'marketing', 'healthcare_clinical', 'healthcare_admin', 'laboratory', 'teaching', 'counseling_support', 'policy_research', 'writing_media', 'other')`,
  ),
]);

export const reviews = pgTable("reviews", {
  id: uuid("id").primaryKey().defaultRandom(),
  rotationId: uuid("rotation_id").notNull().unique().references(() => rotations.id, { onDelete: "cascade" }),
  enjoyment: integer("enjoyment").notNull(),
  learning: integer("learning").notNull(),
  mentorship: integer("mentorship").notNull(),
  clarityGained: integer("clarity_gained").notNull(),
  skillsUsed: text("skills_used").array().notNull().default(sql`'{}'::text[]`),
  freeText: text("free_text"),
  shareFreeText: boolean("share_free_text").notNull().default(false),
  source: text("source").notNull().default("early"),
  createdAt,
  updatedAt,
}, (t) => [
  check("reviews_ratings_range", sql`${t.enjoyment} between 1 and 5 and ${t.learning} between 1 and 5 and ${t.mentorship} between 1 and 5 and ${t.clarityGained} between 1 and 5`),
]);

export const skills = pgTable("skills", {
  id: uuid("id").primaryKey().defaultRandom(),
  name: text("name").notNull(),
  normalizedName: text("normalized_name").notNull(),
  kind: text("kind").notNull(),                       // 'technical' | 'non_technical'
  status: text("status").notNull().default("pending"),// 'approved' | 'pending' | 'rejected'
  createdByUserId: uuid("created_by_user_id").references(() => users.id, { onDelete: "set null" }),
  createdAt,
}, (t) => [
  uniqueIndex("skills_normalized_name_uq").on(t.normalizedName),
  check("skills_kind", sql`${t.kind} in ('technical', 'non_technical')`),
  check("skills_status", sql`${t.status} in ('approved', 'pending', 'rejected')`),
]);

export const feedback = pgTable("feedback", {
  id: uuid("id").primaryKey().defaultRandom(),
  userId: uuid("user_id").notNull().references(() => users.id, { onDelete: "cascade" }),
  page: text("page").notNull(),
  message: text("message").notNull(),
  createdAt,
}, (t) => [
  index("feedback_user_created_idx").on(t.userId, t.createdAt),
]);

export const majorCatalog = pgTable("major_catalog", {
  id: uuid("id").primaryKey().defaultRandom(),
  name: text("name").notNull(),
  normalizedName: text("normalized_name").notNull(),
  category: text("category").notNull(),
  aliases: text("aliases").array().notNull().default(sql`'{}'::text[]`),
  status: text("status").notNull().default("approved"), // 'approved' | 'retired'
  createdAt,
  updatedAt,
}, (t) => [
  uniqueIndex("major_catalog_normalized_name_uq").on(t.normalizedName),
  check("major_catalog_status", sql`${t.status} in ('approved', 'retired')`),
]);

export const majorAliases = pgTable("major_aliases", {
  normalizedName: text("normalized_name").primaryKey(),
  canonicalName: text("canonical_name").notNull(),
  createdAt,
});

export const majorSubmissions = pgTable("major_submissions", {
  id: uuid("id").primaryKey().defaultRandom(),
  userId: uuid("user_id").notNull().references(() => users.id, { onDelete: "cascade" }),
  rawName: text("raw_name").notNull(),
  normalizedName: text("normalized_name").notNull(),
  status: text("status").notNull().default("pending"), // pending | approved | merged | rejected
  catalogId: uuid("catalog_id").references(() => majorCatalog.id, { onDelete: "set null" }),
  mergedIntoName: text("merged_into_name"),
  createdAt,
  updatedAt,
}, (t) => [
  index("major_submissions_user_status_idx").on(t.userId, t.status),
  uniqueIndex("major_submissions_one_pending_per_user").on(t.userId).where(sql`${t.status} = 'pending'`),
  check("major_submissions_status", sql`${t.status} in ('pending', 'approved', 'merged', 'rejected')`),
]);

// Career Atlas (migration 0007). One mark per student per map node. Node ids are the
// stable Atlas ids (dom:, fam:, spec:, occ:onet:). 'pursuing' is the student's chosen
// direction: at most one per student, and it implies Interested.
export const careerAtlasMarks = pgTable("career_atlas_marks", {
  userId: uuid("user_id").notNull().references(() => users.id, { onDelete: "cascade" }),
  nodeId: text("node_id").notNull(),
  mark: text("mark").notNull(), // interested | dismissed | pursuing
  createdAt,
  updatedAt,
}, (t) => [
  primaryKey({ columns: [t.userId, t.nodeId], name: "career_atlas_marks_pk" }),
  uniqueIndex("career_atlas_marks_one_pursuing").on(t.userId).where(sql`${t.mark} = 'pursuing'`),
  check("career_atlas_marks_mark", sql`${t.mark} in ('interested', 'dismissed', 'pursuing')`),
  check("career_atlas_marks_node", sql`${t.nodeId} ~ '^((dom|fam|spec):[a-z0-9-]+|occ:onet:[0-9]{2}-[0-9]{4}[.][0-9]{2})$'`),
]);

// Career Atlas preference answers. One row per student per question id.
export const careerAtlasAnswers = pgTable("career_atlas_answers", {
  userId: uuid("user_id").notNull().references(() => users.id, { onDelete: "cascade" }),
  questionId: text("question_id").notNull(),
  answer: text("answer").notNull(), // a | b | both | unsure
  createdAt,
  updatedAt,
}, (t) => [
  primaryKey({ columns: [t.userId, t.questionId], name: "career_atlas_answers_pk" }),
  check("career_atlas_answers_answer", sql`${t.answer} in ('a', 'b', 'both', 'unsure')`),
  check("career_atlas_answers_question", sql`${t.questionId} ~ '^[a-z0-9-]{1,64}$'`),
]);

// Community (Stage 4, migration 0011). Shown to other students without author names.
export const communityPosts = pgTable("community_posts", {
  id: uuid("id").primaryKey().defaultRandom(),
  // SET NULL so a post others replied to survives its author's account deletion as an erased tombstone (D11).
  authorUserId: uuid("author_user_id").references(() => users.id, { onDelete: "set null" }),
  kind: text("kind").notNull(),                     // question | advice | archetype
  title: text("title").notNull(),
  body: text("body").notNull().default(""),
  employerId: uuid("employer_id").references(() => employers.id, { onDelete: "set null" }),
  roleType: text("role_type"),
  atlasFamily: text("atlas_family"),
  archetypeId: text("archetype_id"),
  archetypeVersion: integer("archetype_version"),
  status: text("status").notNull().default("visible"), // visible | hidden | removed | deleted
  statusVersion: integer("status_version").notNull().default(1),
  createdAt,
  updatedAt,
  editedAt: timestamp("edited_at", { withTimezone: true }),
}, (t) => [
  check("community_posts_kind", sql`${t.kind} in ('question', 'advice', 'archetype')`),
  check("community_posts_status", sql`${t.status} in ('visible', 'hidden', 'removed', 'deleted')`),
  check("community_posts_title_len", sql`char_length(${t.title}) <= 140`),
  check("community_posts_body_len", sql`char_length(${t.body}) <= 4000`),
  index("community_posts_visible_created_idx").on(t.createdAt.desc()).where(sql`${t.status} = 'visible'`),
  index("community_posts_employer_idx").on(t.employerId).where(sql`${t.status} = 'visible'`),
  index("community_posts_author_idx").on(t.authorUserId),
]);

export const communityComments = pgTable("community_comments", {
  id: uuid("id").primaryKey().defaultRandom(),
  postId: uuid("post_id").references(() => communityPosts.id, { onDelete: "cascade" }),
  reviewId: uuid("review_id").references(() => reviews.id, { onDelete: "cascade" }),
  authorUserId: uuid("author_user_id").notNull().references(() => users.id, { onDelete: "cascade" }),
  body: text("body").notNull(),
  status: text("status").notNull().default("visible"), // visible | hidden | removed
  statusVersion: integer("status_version").notNull().default(1),
  createdAt,
  updatedAt,
  editedAt: timestamp("edited_at", { withTimezone: true }),
}, (t) => [
  check("community_comments_one_target", sql`(${t.postId} is null) <> (${t.reviewId} is null)`),
  check("community_comments_status", sql`${t.status} in ('visible', 'hidden', 'removed')`),
  check("community_comments_body_len", sql`char_length(${t.body}) between 1 and 2000`),
  index("community_comments_post_idx").on(t.postId, t.createdAt),
  index("community_comments_review_idx").on(t.reviewId, t.createdAt),
  index("community_comments_author_idx").on(t.authorUserId),
]);

export const communityHelpful = pgTable("community_helpful", {
  id: uuid("id").primaryKey().defaultRandom(),
  userId: uuid("user_id").notNull().references(() => users.id, { onDelete: "cascade" }),
  postId: uuid("post_id").references(() => communityPosts.id, { onDelete: "cascade" }),
  commentId: uuid("comment_id").references(() => communityComments.id, { onDelete: "cascade" }),
  createdAt,
}, (t) => [
  check("community_helpful_one_target", sql`(${t.postId} is null) <> (${t.commentId} is null)`),
  uniqueIndex("community_helpful_post_uq").on(t.userId, t.postId).where(sql`${t.postId} is not null`),
  uniqueIndex("community_helpful_comment_uq").on(t.userId, t.commentId).where(sql`${t.commentId} is not null`),
]);

export const communityReports = pgTable("community_reports", {
  id: uuid("id").primaryKey().defaultRandom(),
  reporterUserId: uuid("reporter_user_id").notNull().references(() => users.id, { onDelete: "cascade" }),
  postId: uuid("post_id").references(() => communityPosts.id, { onDelete: "cascade" }),
  commentId: uuid("comment_id").references(() => communityComments.id, { onDelete: "cascade" }),
  reason: text("reason").notNull(), // spam | private_info | unsafe | off_topic
  createdAt,
  resolvedAt: timestamp("resolved_at", { withTimezone: true }),
}, (t) => [
  check("community_reports_one_target", sql`(${t.postId} is null) <> (${t.commentId} is null)`),
  check("community_reports_reason", sql`${t.reason} in ('spam', 'private_info', 'unsafe', 'off_topic')`),
  uniqueIndex("community_reports_post_uq").on(t.reporterUserId, t.postId).where(sql`${t.postId} is not null`),
  uniqueIndex("community_reports_comment_uq").on(t.reporterUserId, t.commentId).where(sql`${t.commentId} is not null`),
  index("community_reports_open_idx").on(t.createdAt).where(sql`${t.resolvedAt} is null`),
]);

export const communityRateBuckets = pgTable("community_rate_buckets", {
  userId: uuid("user_id").notNull().references(() => users.id, { onDelete: "cascade" }),
  action: text("action").notNull(),
  windowStart: timestamp("window_start", { withTimezone: true }).notNull(),
  count: integer("count").notNull().default(0),
}, (t) => [primaryKey({ columns: [t.userId, t.action, t.windowStart], name: "community_rate_buckets_pk" })]);

// Points a student earns. Migration 0012. One row per onboarded friend, at most 10 per referrer.
// Deleting the referrer removes their rows. Deleting the friend keeps the points and clears the link.
export const pointsLedger = pgTable("points_ledger", {
  id: uuid("id").primaryKey().defaultRandom(),
  userId: uuid("user_id").notNull().references(() => users.id, { onDelete: "cascade" }),
  amount: integer("amount").notNull(),
  reason: text("reason").notNull(),
  referredUserId: uuid("referred_user_id").references(() => users.id, { onDelete: "set null" }),
  slot: integer("slot").notNull(),
  createdAt,
}, (t) => [
  check("points_ledger_reason", sql`${t.reason} in ('referral_onboarded')`),
  check("points_ledger_slot_range", sql`${t.slot} between 1 and 10`),
  unique("points_ledger_user_reason_slot_uq").on(t.userId, t.reason, t.slot),
  unique("points_ledger_reason_referred_uq").on(t.reason, t.referredUserId),
]);

// ---- Advisors (item 15, Stage 6, D9) -----------------------------------------------------------
// A school is a name plus the email domains its people sign in with (UC staff use uc.edu, students
// mail.uc.edu). Founders create schools and approve advisors. Roster emails are stored only as a
// keyed hash. Advisors see an individual student only with that student's grant, and every such
// view is logged for the student to see.

export const schools = pgTable("schools", {
  id: uuid("id").primaryKey().defaultRandom(),
  name: text("name").notNull().unique(),
  createdAt,
}, (t) => [check("schools_name_len", sql`char_length(${t.name}) between 2 and 120`)]);

export const schoolDomains = pgTable("school_domains", {
  domain: text("domain").primaryKey(),
  schoolId: uuid("school_id").notNull().references(() => schools.id, { onDelete: "cascade" }),
  createdAt,
}, (t) => [
  check("school_domains_format", sql`${t.domain} ~ '^[a-z0-9]([a-z0-9-]*[a-z0-9])?(\\.[a-z0-9]([a-z0-9-]*[a-z0-9])?)+$'`),
  index("school_domains_school_idx").on(t.schoolId),
]);

export const advisorAccounts = pgTable("advisor_accounts", {
  userId: uuid("user_id").primaryKey().references(() => users.id, { onDelete: "cascade" }),
  schoolId: uuid("school_id").notNull().references(() => schools.id, { onDelete: "cascade" }),
  displayName: text("display_name").notNull(),
  status: text("status").notNull().default("pending"), // pending | approved | revoked
  requestedAt: timestamp("requested_at", { withTimezone: true }).notNull().defaultNow(),
  decidedAt: timestamp("decided_at", { withTimezone: true }),
  decidedByUserId: uuid("decided_by_user_id").references(() => users.id, { onDelete: "set null" }),
}, (t) => [
  check("advisor_accounts_status", sql`${t.status} in ('pending', 'approved', 'revoked')`),
  check("advisor_accounts_name_len", sql`char_length(${t.displayName}) between 2 and 80`),
  index("advisor_accounts_school_idx").on(t.schoolId),
]);

export const advisorRoster = pgTable("advisor_roster", {
  schoolId: uuid("school_id").notNull().references(() => schools.id, { onDelete: "cascade" }),
  emailHmac: text("email_hmac").notNull(),
  addedByUserId: uuid("added_by_user_id").references(() => users.id, { onDelete: "set null" }),
  createdAt,
}, (t) => [primaryKey({ columns: [t.schoolId, t.emailHmac], name: "advisor_roster_pk" })]);

export const advisorGrants = pgTable("advisor_grants", {
  studentUserId: uuid("student_user_id").notNull().references(() => users.id, { onDelete: "cascade" }),
  schoolId: uuid("school_id").notNull().references(() => schools.id, { onDelete: "cascade" }),
  consentVersion: integer("consent_version").notNull(),
  grantedAt: timestamp("granted_at", { withTimezone: true }).notNull().defaultNow(),
  revokedAt: timestamp("revoked_at", { withTimezone: true }),
}, (t) => [
  primaryKey({ columns: [t.studentUserId, t.schoolId], name: "advisor_grants_pk" }),
  index("advisor_grants_school_active_idx").on(t.schoolId).where(sql`${t.revokedAt} is null`),
]);

export const advisorViewLog = pgTable("advisor_view_log", {
  id: uuid("id").primaryKey().defaultRandom(),
  advisorUserId: uuid("advisor_user_id").references(() => users.id, { onDelete: "set null" }),
  /** Kept when the advisor's account is deleted, so the student's log still says who looked. */
  advisorName: text("advisor_name").notNull(),
  studentUserId: uuid("student_user_id").notNull().references(() => users.id, { onDelete: "cascade" }),
  schoolId: uuid("school_id").notNull().references(() => schools.id, { onDelete: "cascade" }),
  viewedAt: timestamp("viewed_at", { withTimezone: true }).notNull().defaultNow(),
  fields: text("fields").array().notNull().default(sql`'{}'::text[]`),
}, (t) => [index("advisor_view_log_student_idx").on(t.studentUserId, t.viewedAt.desc())]);

// ---- AI usage, advisor chat, anonymous co-op feedback (migration 0015, P1) ---------------------

/**
 * One row per model call. src/lib/ai inserts the row before the call (a reservation that counts
 * toward the D7 cap), fills in the model that answered and the tokens afterwards, and deletes it
 * if the provider never answered. model is empty while a call is in flight.
 */
export const aiUsage = pgTable("ai_usage", {
  id: uuid("id").primaryKey().defaultRandom(),
  userId: uuid("user_id").notNull().references(() => users.id, { onDelete: "cascade" }),
  feature: text("feature").notNull(),
  /** The plan id for per-project caps (resume_bullets). */
  scopeId: uuid("scope_id"),
  model: text("model"),
  tokensIn: integer("tokens_in"),
  tokensOut: integer("tokens_out"),
  createdAt,
}, (t) => [
  check("ai_usage_feature", sql`${t.feature} in ('project_gen', 'project_replan', 'project_chat', 'resume_bullets', 'advisor_chat')`),
  index("ai_usage_user_feature_created_idx").on(t.userId, t.feature, t.createdAt),
]);

export const advisorChatMessages = pgTable("advisor_chat_messages", {
  id: uuid("id").primaryKey().defaultRandom(),
  advisorUserId: uuid("advisor_user_id").notNull().references(() => users.id, { onDelete: "cascade" }),
  schoolId: uuid("school_id").notNull().references(() => schools.id, { onDelete: "cascade" }),
  threadId: uuid("thread_id").notNull(),
  role: text("role").notNull(),
  content: text("content").notNull(),
  toolCalls: jsonb("tool_calls"),
  createdAt,
}, (t) => [
  check("advisor_chat_messages_role", sql`${t.role} in ('user', 'assistant', 'tool')`),
  index("advisor_chat_messages_thread_idx").on(t.advisorUserId, t.threadId, t.createdAt),
  index("advisor_chat_messages_school_idx").on(t.schoolId),
]);

/**
 * Anonymous co-op feedback (L7). author_user_id is stored only so the student can see, edit,
 * delete and export their own items. No advisor-facing query ever selects it.
 */
export const coopFeedback = pgTable("coop_feedback", {
  id: uuid("id").primaryKey().defaultRandom(),
  schoolId: uuid("school_id").notNull().references(() => schools.id, { onDelete: "cascade" }),
  authorUserId: uuid("author_user_id").notNull().references(() => users.id, { onDelete: "cascade" }),
  employerId: uuid("employer_id").references(() => employers.id, { onDelete: "set null" }),
  employerName: text("employer_name"),
  category: text("category").notNull(),
  body: text("body").notNull(),
  showName: boolean("show_name").notNull().default(false),
  status: text("status").notNull().default("visible"),
  createdAt,
  updatedAt,
}, (t) => [
  check("coop_feedback_category", sql`${t.category} in ('workload', 'mentorship', 'safety', 'pay', 'culture', 'other')`),
  check("coop_feedback_body_len", sql`char_length(${t.body}) between 1 and 2000`),
  check("coop_feedback_status", sql`${t.status} in ('visible', 'hidden')`),
  index("coop_feedback_school_employer_idx").on(t.schoolId, t.employerId),
  index("coop_feedback_author_idx").on(t.authorUserId),
]);

export type AiUsage = typeof aiUsage.$inferSelect;
export type AdvisorChatMessage = typeof advisorChatMessages.$inferSelect;
export type CoopFeedback = typeof coopFeedback.$inferSelect;

export type User = typeof users.$inferSelect;
export type School = typeof schools.$inferSelect;
export type AdvisorAccount = typeof advisorAccounts.$inferSelect;
export type Profile = typeof profiles.$inferSelect;
export type Assessment = typeof assessments.$inferSelect;
export type Employer = typeof employers.$inferSelect;
export type Rotation = typeof rotations.$inferSelect;
export type Review = typeof reviews.$inferSelect;
export type SkillRow = typeof skills.$inferSelect;
export type Feedback = typeof feedback.$inferSelect;
export type MajorCatalogRow = typeof majorCatalog.$inferSelect;
export type MajorSubmission = typeof majorSubmissions.$inferSelect;
export type CareerAtlasMark = typeof careerAtlasMarks.$inferSelect;
export type CareerAtlasAnswer = typeof careerAtlasAnswers.$inferSelect;
export type CommunityPost = typeof communityPosts.$inferSelect;
export type CommunityComment = typeof communityComments.$inferSelect;
export type PointsLedger = typeof pointsLedger.$inferSelect;

// Action plans (migration 0009, widened by 0016). One active plan per student; archived plans stay
// intact. 0016 also allows one draft. Child rows use composite FK (plan_id, user_id) so a task
// cannot reference another user's plan. New columns are appended so existing positional fixtures
// keep the original column order.
export const actionPlans = pgTable("action_plans", {
  id: uuid("id").primaryKey(),
  userId: uuid("user_id").notNull().references(() => users.id, { onDelete: "cascade" }),
  goalNodeId: text("goal_node_id").notNull(),
  goalLevel: text("goal_level").notNull(), // specialization | occupation
  goalTitle: text("goal_title").notNull(),
  goalSource: text("goal_source").notNull(), // atlas_pursuing | manual
  draftSource: text("draft_source").notNull(), // template_v1 | ai_project_v1
  status: text("status").notNull(), // draft | active | archived
  weeklyHours: integer("weekly_hours"),
  horizonWeeks: integer("horizon_weeks"),
  createdAt,
  updatedAt,
  kind: text("kind").notNull().default("legacy"), // legacy | skill_project
  occupationId: text("occupation_id"),
  targetSkillIds: text("target_skill_ids").array(),
  hoursPerWeek: smallint("hours_per_week"),
  totalWeeks: smallint("total_weeks"),
  budgetUsd: smallint("budget_usd"),
  styleProfile: jsonb("style_profile"),
  summary: text("summary"),
  why: text("why"),
  deliverable: text("deliverable"),
  materials: jsonb("materials"),
  safetyNote: text("safety_note"),
  completion: jsonb("completion"),
  proofUrl: text("proof_url"),
  resumeBullets: jsonb("resume_bullets"),
  startedAt: timestamp("started_at", { withTimezone: true }),
  completedAt: timestamp("completed_at", { withTimezone: true }),
  adjustmentCount: integer("adjustment_count").notNull().default(0),
  promptVersion: text("prompt_version"),
  model: text("model"),
  feedbackDismissedAt: timestamp("feedback_dismissed_at", { withTimezone: true }),
}, (t) => [
  uniqueIndex("action_plans_id_user_uq").on(t.id, t.userId),
  uniqueIndex("action_plans_one_active").on(t.userId).where(sql`${t.status} = 'active'`),
  uniqueIndex("action_plans_one_draft").on(t.userId).where(sql`${t.status} = 'draft'`),
  index("action_plans_user_status_idx").on(t.userId, t.status),
  check("action_plans_goal_level", sql`${t.goalLevel} in ('specialization', 'occupation')`),
  check("action_plans_goal_source", sql`${t.goalSource} in ('atlas_pursuing', 'manual')`),
  check("action_plans_draft_source", sql`${t.draftSource} in ('template_v1', 'ai_project_v1')`),
  check("action_plans_status", sql`${t.status} in ('draft', 'active', 'archived')`),
  check(
    "action_plans_goal_node",
    sql`${t.goalNodeId} ~ '^((spec):[a-z0-9-]+|occ:onet:[0-9]{2}-[0-9]{4}[.][0-9]{2})$'`,
  ),
  check(
    "action_plans_weekly_hours",
    sql`${t.weeklyHours} is null or (${t.weeklyHours} between 1 and 40)`,
  ),
  check(
    "action_plans_horizon_weeks",
    sql`${t.horizonWeeks} is null or (${t.horizonWeeks} between 1 and 52)`,
  ),
  check("action_plans_kind", sql`${t.kind} in ('legacy', 'skill_project')`),
  check(
    "action_plans_occupation",
    sql`${t.occupationId} is null or ${t.occupationId} ~ '^occ:onet:[0-9]{2}-[0-9]{4}[.][0-9]{2}$'`,
  ),
  check("action_plans_hours_per_week", sql`${t.hoursPerWeek} is null or (${t.hoursPerWeek} between 1 and 20)`),
  check("action_plans_total_weeks", sql`${t.totalWeeks} is null or (${t.totalWeeks} between 2 and 16)`),
  check("action_plans_budget_usd", sql`${t.budgetUsd} is null or (${t.budgetUsd} between 0 and 300)`),
  check("action_plans_adjustment_count", sql`${t.adjustmentCount} >= 0`),
]);

export const actionTasks = pgTable("action_tasks", {
  id: uuid("id").primaryKey(),
  planId: uuid("plan_id").notNull(),
  userId: uuid("user_id").notNull(),
  title: text("title").notNull(),
  description: text("description"),
  phase: text("phase"), // practice | prepare | explore | reflect | null
  status: text("status").notNull(), // todo | doing | done
  sortOrder: integer("sort_order").notNull(),
  origin: text("origin").notNull(), // template | user | preserved | ai
  originKey: text("origin_key"),
  explanation: text("explanation").notNull(),
  dueOn: date("due_on"),
  completedAt: timestamp("completed_at", { withTimezone: true }),
  createdAt,
  updatedAt,
  weekNumber: smallint("week_number"),
  estHours: numeric("est_hours", { precision: 4, scale: 1 }),
  kind: text("kind").notNull().default("core"), // core | stretch
  addedInAdjustment: boolean("added_in_adjustment").notNull().default(false),
}, (t) => [
  foreignKey({
    columns: [t.planId, t.userId],
    foreignColumns: [actionPlans.id, actionPlans.userId],
    name: "action_tasks_plan_user_fk",
  }).onDelete("cascade"),
  index("action_tasks_user_plan_idx").on(t.userId, t.planId),
  uniqueIndex("action_tasks_plan_origin_key_uq").on(t.planId, t.originKey).where(sql`${t.originKey} is not null`),
  check("action_tasks_status", sql`${t.status} in ('todo', 'doing', 'done')`),
  check("action_tasks_origin", sql`${t.origin} in ('template', 'user', 'preserved', 'ai')`),
  check(
    "action_tasks_phase",
    sql`${t.phase} is null or ${t.phase} in ('practice', 'prepare', 'explore', 'reflect')`,
  ),
  check("action_tasks_kind", sql`${t.kind} in ('core', 'stretch')`),
  check("action_tasks_week_number", sql`${t.weekNumber} is null or (${t.weekNumber} between 1 and 16)`),
  check("action_tasks_est_hours", sql`${t.estHours} is null or (${t.estHours} > 0 and ${t.estHours} <= 20)`),
]);

export const actionSkillProgress = pgTable("action_skill_progress", {
  id: uuid("id").primaryKey(),
  planId: uuid("plan_id").notNull(),
  userId: uuid("user_id").notNull(),
  skillName: text("skill_name").notNull(),
  scope: text("scope").notNull(),
  evidence: text("evidence").notNull(),
  skillSource: text("skill_source").notNull(),
  progress: text("progress").notNull().default("unrated"),
  originKey: text("origin_key").notNull(),
  explanation: text("explanation").notNull(),
  createdAt,
  updatedAt,
}, (t) => [
  foreignKey({
    columns: [t.planId, t.userId],
    foreignColumns: [actionPlans.id, actionPlans.userId],
    name: "action_skill_progress_plan_user_fk",
  }).onDelete("cascade"),
  index("action_skill_progress_user_plan_idx").on(t.userId, t.planId),
  uniqueIndex("action_skill_progress_plan_origin_key_uq").on(t.planId, t.originKey),
  check(
    "action_skill_progress_scope",
    sql`${t.scope} in ('shared', 'occupation_specific', 'optional_exploration')`,
  ),
  check("action_skill_progress_evidence", sql`${t.evidence} in ('known', 'suggested', 'unknown')`),
  check("action_skill_progress_skill_source", sql`${t.skillSource} in ('onet', 'editorial')`),
  check("action_skill_progress_progress", sql`${t.progress} in ('unrated', 'learning', 'comfortable')`),
]);

// Skill catalogue for projects (0016). Not the co-op `skills` table: those ids are uuids.
export const actionSkills = pgTable("action_skills", {
  id: text("id").primaryKey(),
  name: text("name").notNull(),
  family: text("family").notNull(),
  description: text("description").notNull().default(""),
  source: text("source").notNull(),
  onetElementId: text("onet_element_id"),
  active: boolean("active").notNull().default(true),
  createdAt,
  updatedAt,
}, (t) => [
  check("action_skills_source", sql`${t.source} in ('onet', 'founder')`),
]);

export const occupationSkills = pgTable("occupation_skills", {
  occupationId: text("occupation_id").notNull(),
  skillId: text("skill_id").notNull().references(() => actionSkills.id, { onDelete: "cascade" }),
  importance: smallint("importance").notNull(),
  targetLevel: smallint("target_level").notNull(),
}, (t) => [
  primaryKey({ name: "occupation_skills_pk", columns: [t.occupationId, t.skillId] }),
  check("occupation_skills_occupation", sql`${t.occupationId} ~ '^occ:onet:[0-9]{2}-[0-9]{4}[.][0-9]{2}$'`),
  check("occupation_skills_importance", sql`${t.importance} between 1 and 5`),
  check("occupation_skills_target_level", sql`${t.targetLevel} between 1 and 5`),
]);

export const studentSkills = pgTable("student_skills", {
  userId: uuid("user_id").notNull().references(() => users.id, { onDelete: "cascade" }),
  skillId: text("skill_id").notNull().references(() => actionSkills.id, { onDelete: "cascade" }),
  rating: smallint("rating").notNull(),
  source: text("source").notNull(),
  updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
}, (t) => [
  primaryKey({ name: "student_skills_pk", columns: [t.userId, t.skillId] }),
  check("student_skills_rating", sql`${t.rating} between 1 and 5`),
  check("student_skills_source", sql`${t.source} in ('self', 'project')`),
]);

export const projectChatMessages = pgTable("project_chat_messages", {
  id: uuid("id").primaryKey(),
  planId: uuid("plan_id").notNull(),
  userId: uuid("user_id").notNull().references(() => users.id, { onDelete: "cascade" }),
  role: text("role").notNull(),
  content: text("content").notNull(),
  createdAt,
}, (t) => [
  foreignKey({
    columns: [t.planId, t.userId],
    foreignColumns: [actionPlans.id, actionPlans.userId],
    name: "project_chat_messages_plan_user_fk",
  }).onDelete("cascade"),
  index("project_chat_messages_plan_created_idx").on(t.planId, t.createdAt),
  index("project_chat_messages_user_idx").on(t.userId),
  check("project_chat_messages_role", sql`${t.role} in ('user', 'assistant')`),
  check("project_chat_messages_content", sql`char_length(${t.content}) between 1 and 8000`),
]);

export const projectCheckins = pgTable("project_checkins", {
  id: uuid("id").primaryKey(),
  planId: uuid("plan_id").notNull(),
  userId: uuid("user_id").notNull().references(() => users.id, { onDelete: "cascade" }),
  weekNumber: smallint("week_number").notNull(),
  difficulty: text("difficulty").notNull(),
  hoursSpent: numeric("hours_spent", { precision: 4, scale: 1 }),
  note: text("note"),
  createdAt,
}, (t) => [
  foreignKey({
    columns: [t.planId, t.userId],
    foreignColumns: [actionPlans.id, actionPlans.userId],
    name: "project_checkins_plan_user_fk",
  }).onDelete("cascade"),
  unique("project_checkins_plan_week_uq").on(t.planId, t.weekNumber),
  index("project_checkins_user_idx").on(t.userId),
  check("project_checkins_difficulty", sql`${t.difficulty} in ('too_easy', 'about_right', 'too_hard')`),
  check("project_checkins_week_number", sql`${t.weekNumber} between 1 and 16`),
  check("project_checkins_hours_spent", sql`${t.hoursSpent} is null or (${t.hoursSpent} between 0 and 80)`),
  check("project_checkins_note", sql`${t.note} is null or char_length(${t.note}) <= 2000`),
]);

export const serviceFeedback = pgTable("service_feedback", {
  id: uuid("id").primaryKey(),
  userId: uuid("user_id").notNull().references(() => users.id, { onDelete: "cascade" }),
  planId: uuid("plan_id").references(() => actionPlans.id, { onDelete: "set null" }),
  context: text("context").notNull(),
  rating: smallint("rating").notNull(),
  worked: text("worked"),
  change: text("change"),
  okToContact: boolean("ok_to_contact").notNull().default(false),
  createdAt,
}, (t) => [
  foreignKey({
    columns: [t.planId, t.userId],
    foreignColumns: [actionPlans.id, actionPlans.userId],
    name: "service_feedback_plan_user_fk",
  }).onDelete("no action"),
  index("service_feedback_user_idx").on(t.userId),
  uniqueIndex("service_feedback_plan_uq").on(t.planId).where(sql`${t.planId} is not null`),
  index("service_feedback_created_idx").on(t.createdAt),
  check("service_feedback_context", sql`${t.context} in ('project_complete')`),
  check("service_feedback_rating", sql`${t.rating} between 1 and 5`),
  check("service_feedback_worked", sql`${t.worked} is null or char_length(${t.worked}) <= 2000`),
  check("service_feedback_change", sql`${t.change} is null or char_length(${t.change}) <= 2000`),
]);

export type ActionPlan = typeof actionPlans.$inferSelect;
export type ActionTask = typeof actionTasks.$inferSelect;
export type ActionSkillProgress = typeof actionSkillProgress.$inferSelect;
export type ActionSkill = typeof actionSkills.$inferSelect;
export type StudentSkill = typeof studentSkills.$inferSelect;
export type ProjectChatMessageRow = typeof projectChatMessages.$inferSelect;
export type ProjectCheckin = typeof projectCheckins.$inferSelect;
export type ServiceFeedback = typeof serviceFeedback.$inferSelect;
