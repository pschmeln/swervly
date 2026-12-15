import { exportAdvisor } from "@/features/advisors/server";
import { isClerkAPIResponseError } from "@clerk/nextjs/errors";
import { communityAccountDeletion, exportCommunity } from "@/features/community/server";
import { clerkClient } from "@clerk/nextjs/server";
import { and, asc, eq, isNotNull, isNull, sql } from "drizzle-orm";
import { db } from "@/db";
import {
  careerAtlasAnswers,
  careerAtlasMarks,
  type CareerAtlasAnswer,
  type CareerAtlasMark,
  assessments,
  communityHelpful,
  communityReports,
  employers,
  feedback,
  majorSubmissions,
  profiles,
  reviews,
  rotations,
  skills,
  users,
  type PointsLedger,
  type Assessment,
  type Profile,
  type Review,
  type Rotation,
  type User,
} from "@/db/schema";
import { actionAccountDeletion, exportActionData } from "@/features/action/server";
import { advisorChatExportQuery, coopFeedbackExportQuery } from "@/features/advisors/exports";
import { aiUsageExportQuery } from "@/lib/ai/usage";
import { placeByGeoid } from "@/features/location/places";
import { resolveLocationWrite } from "@/features/location/write";
import { loadMajorSearchContext } from "@/features/majors/load";
import { resolveMajorWrite, type ProfileWriteInput } from "@/features/majors/selection";
import { ApiError } from "@/lib/api";
import { reportFailure } from "@/lib/sentry";
import { PRIVACY_POLICY_VERSION } from "@/features/privacy/policy-version";
import { SHARE_REVIEWS_CONSENT_VERSION } from "@/features/privacy/share-consent";
import { type AssessmentInput } from "./schemas";
import { captureEvent } from "@/lib/analytics";
import { pointsLedgerExportQuery, referralOnboardingAward } from "./referrals";
import { scoreMiniIpip, toProfileVector, VECTOR_VERSION } from "./scoring";
import { textArraySql } from "./text-array-sql";
import { isUndefinedTable, resultRows } from "@/lib/db-errors";

const CLERK_ERROR_CODE = /^[a-z0-9_]{1,64}$/;

function numberRecord(value: object): Record<string, number> {
  const record: Record<string, number> = {};
  for (const [key, entry] of Object.entries(value)) {
    if (typeof entry !== "number") {
      throw new Error("number_record_invalid");
    }
    record[key] = entry;
  }
  return record;
}

function clerkErrorCode(error: unknown): string {
  if (!isClerkAPIResponseError(error)) return "unknown";
  const code = error.errors[0]?.code;
  if (typeof code === "string" && CLERK_ERROR_CODE.test(code)) return code;
  return "unknown";
}

function profileFields(input: ProfileWriteInput) {
  return {
    school: input.school,
    goal: input.goal,
    goalNotes: input.goalNotes ?? null,
    constraintsNotes: input.constraintsNotes ?? null,
    updatedAt: sql`now()`,
  };
}

/**
 * SET fragment for turning on review sharing from onboarding or the profile.
 * Keeps the original time only for consent to the current terms; consent to
 * older terms (a lower version) is replaced with now() and the current version.
 */
/**
 * SET fragment recording agreement to the current privacy policy. Every profile save sends
 * consentPrivacy: true (onboarding asks for it; Profile can only be reached after it).
 * Agreement to an older version is replaced with now() and the current version.
 */
export function privacyPolicySql() {
  return sql`, consent_privacy_at = case when privacy_policy_version = ${PRIVACY_POLICY_VERSION} then coalesce(consent_privacy_at, now()) else now() end, privacy_policy_version = ${PRIVACY_POLICY_VERSION}`;
}

export function shareReviewsConsentSql(consenting: boolean) {
  if (!consenting) return sql``;
  return sql`, share_reviews_consent_at = case when share_reviews_consent_version = ${SHARE_REVIEWS_CONSENT_VERSION} then coalesce(share_reviews_consent_at, now()) else now() end, share_reviews_consent_version = ${SHARE_REVIEWS_CONSENT_VERSION}`;
}

export async function saveProfile(
  userId: string,
  input: ProfileWriteInput,
): Promise<{ user: User; profile: Profile }> {
  const location = resolveLocationWrite(input, placeByGeoid);
  if (!location.ok) {
    throw new ApiError(400, "invalid_body", "Check the fields below and try again.", location.fields);
  }
  const place = location.write;
  const context = await loadMajorSearchContext();
  const resolved = resolveMajorWrite(input, context);
  if (!resolved.ok) {
    throw new ApiError(400, "invalid_body", "Check the fields below and try again.", {
      majorSelection: resolved.message,
    });
  }

  const write = resolved.write;
  const fields = profileFields(input);
  const conflict = () =>
    new ApiError(409, "conflict", "Your major changed while this was saving. Reload and try again.");
  const shareSql = shareReviewsConsentSql(input.consentShareReviews === true);
  const userSet = sql`
    major = ${write.major},
    major_source = ${write.source},
    custom_major_text = ${write.customMajorText},
    exploring_majors = ${write.exploringMajors},
    year = ${input.year},
    consent_data_use_at = coalesce(consent_data_use_at, now()),
    updated_at = now()
    ${privacyPolicySql()}
    ${shareSql}
  `;
  // The profile write is the statement's main query, so it runs only when `changed` has a row.
  const profileWrite = sql`
    insert into profiles (
      user_id, school, goal, goal_notes, constraints_notes,
      home_place_geoid, home_label, home_lat, home_lng, radius_miles, open_to_anywhere, open_to_remote,
      priorities, updated_at
    )
    select
      ${userId}::uuid,
      ${fields.school},
      ${fields.goal},
      ${fields.goalNotes},
      ${fields.constraintsNotes},
      ${place.homePlaceGeoid},
      ${place.homeLabel},
      ${place.homeLat}::double precision,
      ${place.homeLng}::double precision,
      ${place.radiusMiles}::integer,
      ${place.openToAnywhere},
      ${place.openToRemote},
      ${textArraySql(input.priorities ?? [])},
      now()
    from changed
    on conflict (user_id) do update set
      school = excluded.school,
      goal = excluded.goal,
      goal_notes = excluded.goal_notes,
      constraints_notes = excluded.constraints_notes,
      home_place_geoid = excluded.home_place_geoid,
      home_label = excluded.home_label,
      home_lat = excluded.home_lat,
      home_lng = excluded.home_lng,
      radius_miles = excluded.radius_miles,
      open_to_anywhere = excluded.open_to_anywhere,
      open_to_remote = excluded.open_to_remote,
      priorities = ${input.priorities === undefined ? sql`profiles.priorities` : sql`excluded.priorities`},
      updated_at = now()
    returning user_id as id
  `;

  if (write.submission) {
    const [existing] = await db
      .select({ id: majorSubmissions.id })
      .from(majorSubmissions)
      .where(and(eq(majorSubmissions.userId, userId), eq(majorSubmissions.status, "pending")))
      .limit(1);
    const saved = existing
      ? await db.execute<{ id: string }>(sql`
          with renamed as (
            update major_submissions
            set raw_name = ${write.submission.rawName},
                normalized_name = ${write.submission.normalizedName},
                updated_at = now()
            where id = ${existing.id}::uuid
              and user_id = ${userId}::uuid
              and status = 'pending'
            returning id
          ),
          changed as (
            update users
            set ${userSet},
                major_submission_id = ${existing.id}::uuid
            where users.id = ${userId}::uuid
              and exists (select 1 from renamed)
            returning users.id
          )
          ${profileWrite}
        `)
      : await db.execute<{ id: string }>(sql`
          with inserted as (
            insert into major_submissions (id, user_id, raw_name, normalized_name, status)
            values (
              ${crypto.randomUUID()}::uuid,
              ${userId}::uuid,
              ${write.submission.rawName},
              ${write.submission.normalizedName},
              'pending'
            )
            on conflict (user_id) where status = 'pending' do nothing
            returning id
          ),
          changed as (
            update users
            set ${userSet},
                major_submission_id = (select id from inserted)
            where users.id = ${userId}::uuid
              and exists (select 1 from inserted)
            returning users.id
          )
          ${profileWrite}
        `);
    if (resultRows(saved).length === 0) throw conflict();
  } else {
    const saved = await db.execute<{ id: string }>(sql`
      with changed as (
        update users
        set ${userSet},
            major_submission_id = null
        where users.id = ${userId}::uuid
        returning users.id
      )
      ${profileWrite}
    `);
    if (resultRows(saved).length === 0) throw new Error("profile_write_missing");
  }

  const [user] = await db.select().from(users).where(eq(users.id, userId)).limit(1);
  const [profile] = await db.select().from(profiles).where(eq(profiles.userId, userId)).limit(1);
  if (!user || !profile) {
    throw new Error("profile_write_missing");
  }

  return { user, profile };
}

export function onboardingResumeStep(
  hasProfile: boolean,
  consentPrivacyAt: Date | null,
  consentDataUseAt: Date | null,
  hasSchool = true,
): 1 | 3 {
  // Share-reviews consent is optional and must not force users back to step 1.
  if (
    hasProfile &&
    hasSchool &&
    consentPrivacyAt != null &&
    consentDataUseAt != null
  ) {
    return 3;
  }
  return 1;
}

export async function saveAssessment(
  userId: string,
  input: AssessmentInput,
): Promise<{ scored: ReturnType<typeof scoreMiniIpip>; onboarded: boolean }> {
  const [existing] = await db
    .select({
      userId: profiles.userId,
      consentPrivacyAt: users.consentPrivacyAt,
      consentDataUseAt: users.consentDataUseAt,
    })
    .from(profiles)
    .innerJoin(users, and(eq(users.id, profiles.userId), eq(users.id, userId)))
    .where(eq(profiles.userId, userId))
    .limit(1);

  if (!existing) {
    throw new ApiError(
      409,
      "profile_required",
      "Save your profile before the quiz.",
    );
  }

  if (existing.consentPrivacyAt == null || existing.consentDataUseAt == null) {
    throw new ApiError(
      409,
      "consent_required",
      "Accept both consents before the quiz.",
    );
  }

  const answers = numberRecord(input.answers);
  const scored = scoreMiniIpip(answers);

  await db.batch([
    db.insert(assessments).values({
      id: crypto.randomUUID(),
      userId,
      instrument: input.instrument,
      rawAnswers: answers,
      scored: numberRecord(scored),
    }),
    db
      .update(profiles)
      .set({
        profileVector: toProfileVector(answers),
        vectorVersion: VECTOR_VERSION,
        updatedAt: sql`now()`,
      })
      .where(eq(profiles.userId, userId)),
    // The end-of-quiz choice. Undecided students always see majors, so it is not stored for them.
    ...(input.exploringMajors === undefined
      ? []
      : [
          db
            .update(users)
            .set({ exploringMajors: input.exploringMajors, updatedAt: sql`now()` })
            .where(and(eq(users.id, userId), sql`${users.majorSource} is distinct from 'undecided'`)),
        ]),
    // Before onboarded_at is set, so a retake (already set) matches no award row.
    referralOnboardingAward(userId),
    db
      .update(users)
      .set({
        onboardedAt: sql`now()`,
        updatedAt: sql`now()`,
      })
      .where(
        and(
          eq(users.id, userId),
          isNull(users.onboardedAt),
          isNotNull(users.consentPrivacyAt),
          isNotNull(users.consentDataUseAt),
        ),
      ),
  ]);

  const [saved] = await db
    .select({ onboardedAt: users.onboardedAt })
    .from(users)
    .where(eq(users.id, userId))
    .limit(1);
  const onboardedAt = saved?.onboardedAt ?? null;

  if (onboardedAt != null) {
    await captureEvent("quiz_finished", userId);
  }

  return { scored, onboarded: onboardedAt != null };
}

export type AccountExportRotation = Rotation & {
  employerName: string;
  review: Review | null;
};

export type AccountExport = {
  user: User;
  profile: Profile | null;
  assessments: Assessment[];
  rotations: AccountExportRotation[];
  /** Career Atlas marks and answers. Empty when the tables don't exist yet on this database. */
  careerAtlas: { marks: CareerAtlasMark[]; answers: CareerAtlasAnswer[] };
  /** Posts and answers the student wrote in Community. */
  community: Awaited<ReturnType<typeof exportCommunity>>;
  /** Action plans, tasks, skill progress, and this caller's project rows. Empty when migration 0009 is not applied. Private only. */
  action: Awaited<ReturnType<typeof exportActionData>>;
  /** This student's points. user.referralCode is the invite code. Requires migration 0012. */
  points: PointsLedger[];
  /** The person's advisor account, if they asked for one (item 15). */
  advisor: Awaited<ReturnType<typeof exportAdvisor>>;
  /** AI calls, the person's advisor-assistant messages, and anonymous co-op feedback they wrote. Migration 0015. */
  aiAndFeedback: AiAndFeedbackExport;
  /** Feedback this person sent to the Swervly team. */
  teamFeedback: CallerOwnedRows["teamFeedback"];
  /** Majors this person submitted, whatever the moderation status. */
  majorSubmissions: CallerOwnedRows["majorSubmissions"];
  /** Helpful marks this person gave. */
  helpfulMarks: CallerOwnedRows["helpfulMarks"];
  /** Reports this person submitted. No reporter id and no moderator fields. */
  reportsSubmitted: CallerOwnedRows["reportsSubmitted"];
  /** Employers this person added that are still pending. */
  pendingEmployers: CallerOwnedRows["pendingEmployers"];
  /** Skills this person added that are still pending. */
  pendingSkills: CallerOwnedRows["pendingSkills"];
};

type AiAndFeedbackExport = {
  aiUsage: Awaited<ReturnType<typeof aiUsageExportQuery>>;
  advisorChatMessages: Awaited<ReturnType<typeof advisorChatExportQuery>>;
  coopFeedback: Awaited<ReturnType<typeof coopFeedbackExportQuery>>;
};

async function exportAiAndFeedback(userId: string): Promise<AiAndFeedbackExport> {
  try {
    const [aiUsage, advisorChatMessages, coopFeedback] = await db.batch([
      aiUsageExportQuery(userId),
      advisorChatExportQuery(userId),
      coopFeedbackExportQuery(userId),
    ]);
    return { aiUsage, advisorChatMessages, coopFeedback };
  } catch (error) {
    // A database without migration 0015 (no such table) still exports everything else. Any
    // other error fails the export, as it would for the rest of the account.
    if (isUndefinedTable(error)) return { aiUsage: [], advisorChatMessages: [], coopFeedback: [] };
    throw error;
  }
}

async function exportCareerAtlas(userId: string): Promise<AccountExport["careerAtlas"]> {
  try {
    const [marks, answers] = await db.batch([
      db.select().from(careerAtlasMarks).where(eq(careerAtlasMarks.userId, userId)).orderBy(asc(careerAtlasMarks.nodeId)),
      db.select().from(careerAtlasAnswers).where(eq(careerAtlasAnswers.userId, userId)).orderBy(asc(careerAtlasAnswers.questionId)),
    ]);
    return { marks, answers };
  } catch {
    // Kept separate from the main export so a database without migration 0007 still exports everything else.
    return { marks: [], answers: [] };
  }
}

/** One section of the caller's own rows. A missing table (42P01) is an empty list. Any other error fails the export. */
async function exportSection<T>(query: Parameters<typeof db.batch>[0][number]): Promise<T[]> {
  try {
    const [rows] = await db.batch([query]);
    return rows as T[];
  } catch (error) {
    if (isUndefinedTable(error)) return [];
    throw error;
  }
}

export function teamFeedbackExportQuery(userId: string) {
  return db
    .select({
      id: feedback.id,
      page: feedback.page,
      message: feedback.message,
      createdAt: feedback.createdAt,
    })
    .from(feedback)
    .where(eq(feedback.userId, userId))
    .orderBy(asc(feedback.createdAt), asc(feedback.id));
}

export function majorSubmissionsExportQuery(userId: string) {
  return db
    .select({
      id: majorSubmissions.id,
      rawName: majorSubmissions.rawName,
      normalizedName: majorSubmissions.normalizedName,
      status: majorSubmissions.status,
      catalogId: majorSubmissions.catalogId,
      mergedIntoName: majorSubmissions.mergedIntoName,
      createdAt: majorSubmissions.createdAt,
      updatedAt: majorSubmissions.updatedAt,
    })
    .from(majorSubmissions)
    .where(eq(majorSubmissions.userId, userId))
    .orderBy(asc(majorSubmissions.createdAt), asc(majorSubmissions.id));
}

export function helpfulMarksExportQuery(userId: string) {
  return db
    .select({
      id: communityHelpful.id,
      postId: communityHelpful.postId,
      commentId: communityHelpful.commentId,
      createdAt: communityHelpful.createdAt,
    })
    .from(communityHelpful)
    .where(eq(communityHelpful.userId, userId))
    .orderBy(asc(communityHelpful.createdAt), asc(communityHelpful.id));
}

/** The caller's own reports only. reporterUserId is omitted so another reporter's id is never selected. */
export function reportsSubmittedExportQuery(userId: string) {
  return db
    .select({
      id: communityReports.id,
      postId: communityReports.postId,
      commentId: communityReports.commentId,
      reason: communityReports.reason,
      createdAt: communityReports.createdAt,
      resolvedAt: communityReports.resolvedAt,
    })
    .from(communityReports)
    .where(eq(communityReports.reporterUserId, userId))
    .orderBy(asc(communityReports.createdAt), asc(communityReports.id));
}

export function pendingEmployersExportQuery(userId: string) {
  return db
    .select({
      id: employers.id,
      name: employers.name,
      normalizedName: employers.normalizedName,
      industry: employers.industry,
      city: employers.city,
      status: employers.status,
      createdAt: employers.createdAt,
    })
    .from(employers)
    .where(and(eq(employers.createdByUserId, userId), eq(employers.status, "pending")))
    .orderBy(asc(employers.createdAt), asc(employers.id));
}

export function pendingSkillsExportQuery(userId: string) {
  return db
    .select({
      id: skills.id,
      name: skills.name,
      normalizedName: skills.normalizedName,
      kind: skills.kind,
      status: skills.status,
      createdAt: skills.createdAt,
    })
    .from(skills)
    .where(and(eq(skills.createdByUserId, userId), eq(skills.status, "pending")))
    .orderBy(asc(skills.createdAt), asc(skills.id));
}

export type CallerOwnedRows = {
  teamFeedback: Awaited<ReturnType<typeof teamFeedbackExportQuery>>;
  majorSubmissions: Awaited<ReturnType<typeof majorSubmissionsExportQuery>>;
  helpfulMarks: Awaited<ReturnType<typeof helpfulMarksExportQuery>>;
  reportsSubmitted: Awaited<ReturnType<typeof reportsSubmittedExportQuery>>;
  pendingEmployers: Awaited<ReturnType<typeof pendingEmployersExportQuery>>;
  pendingSkills: Awaited<ReturnType<typeof pendingSkillsExportQuery>>;
};

/** Feedback, major submissions, Helpful marks, reports, and pending employers and skills for this user only. */
export async function exportCallerOwnedRows(userId: string): Promise<CallerOwnedRows> {
  const [teamFeedback, majorSubmissions, helpfulMarks, reportsSubmitted, pendingEmployers, pendingSkills] =
    await Promise.all([
      exportSection<CallerOwnedRows["teamFeedback"][number]>(teamFeedbackExportQuery(userId)),
      exportSection<CallerOwnedRows["majorSubmissions"][number]>(majorSubmissionsExportQuery(userId)),
      exportSection<CallerOwnedRows["helpfulMarks"][number]>(helpfulMarksExportQuery(userId)),
      exportSection<CallerOwnedRows["reportsSubmitted"][number]>(reportsSubmittedExportQuery(userId)),
      exportSection<CallerOwnedRows["pendingEmployers"][number]>(pendingEmployersExportQuery(userId)),
      exportSection<CallerOwnedRows["pendingSkills"][number]>(pendingSkillsExportQuery(userId)),
    ]);
  return { teamFeedback, majorSubmissions, helpfulMarks, reportsSubmitted, pendingEmployers, pendingSkills };
}

export async function exportAccount(userId: string): Promise<AccountExport> {
  const [userRows, profileRows, assessmentRows, rotationRows, pointRows] = await db.batch([
    db.select().from(users).where(eq(users.id, userId)).limit(1),
    db.select().from(profiles).where(eq(profiles.userId, userId)).limit(1),
    db
      .select()
      .from(assessments)
      .where(eq(assessments.userId, userId))
      .orderBy(asc(assessments.takenAt), asc(assessments.id)),
    db
      .select({
        rotation: rotations,
        review: reviews,
        employerName: employers.name,
      })
      .from(rotations)
      .innerJoin(employers, eq(rotations.employerId, employers.id))
      .leftJoin(reviews, eq(reviews.rotationId, rotations.id))
      .where(eq(rotations.userId, userId))
      .orderBy(asc(rotations.rotationNumber)),
    pointsLedgerExportQuery(userId),
  ]);

  const user = userRows[0];
  if (!user) {
    throw new Error("account_export_missing");
  }

  return {
    user,
    profile: profileRows[0] ?? null,
    careerAtlas: await exportCareerAtlas(userId),
    community: await exportCommunity(userId),
    action: await exportActionData(userId),
    points: pointRows,
    advisor: await exportAdvisor(userId),
    aiAndFeedback: await exportAiAndFeedback(userId),
    ...(await exportCallerOwnedRows(userId)),
    assessments: assessmentRows,
    rotations: rotationRows.map((row) => ({
      ...row.rotation,
      employerName: row.employerName,
      review: row.review,
    })),
  };
}

export async function deleteAccount(user: User): Promise<void> {
  if (user.id.length === 0) {
    throw new Error("missing_user_id");
  }

  if (user.clerkId.length === 0) {
    const failure = new ApiError(
      500,
      "delete_failed",
      "We could not delete your account. Nothing was removed. Email support@swervly.com and we will do it for you.",
    );
    reportFailure("clerk_delete_failed", "missing_clerk_id", { error: failure, status: failure.status });
    throw failure;
  }

  // Rows first, in one batch, so a database failure removes nothing and Clerk is never called.
  // The users delete cascades this person's profile, quiz, co-ops, reviews, points, feedback,
  // major submissions, Helpful marks, and reports. Pending employers and skills stay, with
  // created_by_user_id set null. Driver errors can include the SQL text, so a failure is
  // logged as the user id only.
  try {
    try {
      await db.batch([
        ...actionAccountDeletion(user.id),
        ...communityAccountDeletion(user.id),
        db.delete(users).where(eq(users.id, user.id)),
      ]);
    } catch (error) {
      // 0016 is not on this database yet. The users delete still cascades the older tables.
      if (!isUndefinedTable(error)) throw error;
      await db.batch([...communityAccountDeletion(user.id), db.delete(users).where(eq(users.id, user.id))]);
    }
  } catch {
    const failure = new ApiError(
      500,
      "delete_failed",
      "We could not delete your account. Nothing was removed. Please try again, or email support@swervly.com.",
    );
    reportFailure("account_rows_delete_failed", user.id, { error: failure, status: failure.status });
    throw failure;
  }

  // The rows are gone. A Clerk 404 is the end state we want. Any other Clerk failure leaves
  // the sign-in in place; the next sign-in creates an empty account, and a retry deletes that.
  // The report detail is the Clerk error code only.
  try {
    const client = await clerkClient();
    await client.users.deleteUser(user.clerkId);
  } catch (error) {
    const alreadyGone = isClerkAPIResponseError(error) && error.status === 404;
    if (!alreadyGone) {
      const failure = new ApiError(
        502,
        "delete_failed",
        "Your account data was deleted, but we could not delete your sign-in account. Please try again, or email support@swervly.com.",
      );
      reportFailure("clerk_delete_after_rows_failed", clerkErrorCode(error), {
        error: failure,
        status: failure.status,
      });
      throw failure;
    }
  }
}
