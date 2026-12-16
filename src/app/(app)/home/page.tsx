import { count, desc, eq } from "drizzle-orm";
import { INSTRUMENT } from "@/content/mini-ipip";
import { db } from "@/db";
import { assessments, rotations } from "@/db/schema";
import { careerRoleLabel } from "@/features/direction/career-roles";
import { loadChosenDirection } from "@/features/direction/chosen";
import { loadDirection } from "@/features/direction/server";
import { homePlanSummary } from "@/features/action/adjust";
import { getActivePlan } from "@/features/action/server";
import { HomeHub, homeTraits, majorLine } from "@/features/home/hub";
import { nextStep, type PlanSummary } from "@/features/home/next-step";
import { requireUser } from "@/lib/auth";

export const metadata = { title: "Home" };

export default async function HomePage() {
  const user = await requireUser();
  const [countRows, assessmentRows] = await Promise.all([
    db.select({ value: count() }).from(rotations).where(eq(rotations.userId, user.id)),
    db
      .select({ instrument: assessments.instrument })
      .from(assessments)
      .where(eq(assessments.userId, user.id))
      .orderBy(desc(assessments.takenAt))
      .limit(1),
  ]);
  const rotationCount = Number(countRows[0]?.value ?? 0);
  const quizDone = assessmentRows[0]?.instrument === INSTRUMENT;
  const canReview = user.onboardedAt != null;
  const [direction, chosen, plan] = await Promise.all([
    quizDone ? loadDirection(user) : Promise.resolve(null),
    loadChosenDirection(user.id),
    loadPlanSummary(user.id),
  ]);
  const next = nextStep({
    onboarded: canReview,
    quizDone: quizDone && direction != null,
    chosenTitle: chosen?.title ?? null,
    plan,
  });

  return (
    <HomeHub
      next={next}
      quizDone={quizDone && direction != null}
      canReview={canReview}
      rotationCount={rotationCount}
      majorLine={majorLine(user)}
      traits={direction ? homeTraits(direction.traits, direction.readings) : []}
      suggestions={direction?.suggestions ?? []}
      interested={(direction?.interestedRoles ?? []).map((roleType) => ({ roleType, label: careerRoleLabel(roleType) }))}
      chosen={chosen}
    />
  );
}

/** The active plan's goal and the current week's next open step, or null. Read-only; null when Action is unavailable. */
async function loadPlanSummary(userId: string): Promise<PlanSummary | null> {
  try {
    const bundle = await getActivePlan(userId);
    // Only a generated project has real next steps; an old-style plan sends the student to My plan.
    if (!bundle || bundle.plan.kind !== "skill_project") return null;
    return homePlanSummary(bundle.plan, bundle.tasks, new Date());
  } catch {
    return null;
  }
}
