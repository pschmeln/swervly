import { ACTION_HREF } from "@/features/action-ui/paths";
import { ROUTES } from "@/lib/constants";

/**
 * The one primary call to action on Home (V1-08, Nov 24, 2026). New and returning
 * students both get exactly one: the first unfinished step of Self → Direction → Action.
 * A co-op review is never the next step; it stays a secondary, contextual link.
 */
export type NextStep = {
  key: "onboarding" | "quiz" | "direction" | "plan" | "continue";
  title: string;
  body: string;
  cta: string;
  href: string;
  /** The project's next open steps (up to three), shown as a list under the title. */
  items?: string[];
};

/** What Home knows about the student's active plan (read from Action, never changed here). */
export type PlanSummary = { goalTitle: string; nextTask: string | null; nextTasks?: string[] };

export type NextStepInput = {
  onboarded: boolean;
  quizDone: boolean;
  /** Title of the career map node the student chose, or null. */
  chosenTitle: string | null;
  plan: PlanSummary | null;
};

export function nextStep({ onboarded, quizDone, chosenTitle, plan }: NextStepInput): NextStep {
  if (!onboarded) {
    return {
      key: "onboarding",
      title: "Finish your profile",
      body: "Your major, your year and a short quiz about how you work. A few minutes, no right answers.",
      cta: "Finish your profile",
      href: ROUTES.onboarding,
    };
  }
  if (!quizDone) {
    return {
      key: "quiz",
      title: "Take the quiz",
      body: "Quick statements about how you like to work. Swervly uses your answers to suggest directions.",
      cta: "Take the quiz",
      href: `${ROUTES.onboarding}?retake=1`,
    };
  }
  if (plan) {
    const items = plan.nextTasks ?? (plan.nextTask ? [plan.nextTask] : []);
    return {
      key: "continue",
      title: `Keep going on ${plan.goalTitle}`,
      body: items.length > 0 ? "Your next steps:" : "This week's steps are done. Check in on My plan.",
      cta: "Open my plan",
      href: ACTION_HREF,
      ...(items.length > 0 ? { items } : {}),
    };
  }
  if (chosenTitle) {
    return {
      key: "plan",
      title: `Make a plan for ${chosenTitle}`,
      body: "Rate your skills, set your time and budget, and get a project built for your direction.",
      cta: "Make my plan",
      href: ACTION_HREF,
    };
  }
  return {
    key: "direction",
    title: "Choose a direction to explore",
    body: "See why each suggestion might suit you, compare careers, and pick one to try.",
    cta: "Explore directions",
    href: ROUTES.direction,
  };
}
