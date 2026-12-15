/** Shared types for the weekly plan, the helper, and schedule changes. No server imports. */

export const OFFERS = ["add_more", "lighten", "catch_up", "finish_early"] as const;
export type Offer = (typeof OFFERS)[number];
export type ScheduleChange = Offer | "timeframe";

export type Difficulty = "too_easy" | "about_right" | "too_hard";

export const REPLAN_CAP_MESSAGE = "You've used your schedule changes for this week. Try again later.";
export const CHAT_CAP_MESSAGE = "You've used your project helper messages for today. Try again later.";

export type WeeklyTaskView = {
  id: string;
  title: string;
  status: "todo" | "doing" | "done";
  kind: "core" | "stretch";
  hours: number;
};

export type WeeklyWeekView = {
  weekNumber: number;
  goal: string;
  tasks: WeeklyTaskView[];
};

export type WeeklyMessage = {
  id: string;
  role: "user" | "assistant";
  content: string;
};

export type WeeklyPlanView = {
  planId: string;
  title: string;
  safetyNote: string | null;
  currentWeek: number;
  hoursPerWeek: number;
  totalWeeks: number;
  budgetUsd: number;
  weeks: WeeklyWeekView[];
  /** The week to ask about, or null when no check-in is due. */
  dueCheckin: number | null;
  offers: Offer[];
  checkedInWeeks: number[];
  messages: WeeklyMessage[];
  capReached: boolean;
};

export type ProposedTask = {
  title: string;
  hours: number;
  kind: "core" | "stretch";
};

export type ProposedWeek = {
  week_number: number;
  goal: string;
  tasks: ProposedTask[];
};

export type ReplanProposal = {
  hoursPerWeek: number;
  totalWeeks: number;
  budgetUsd: number;
  weeks: ProposedWeek[];
};

export type ReplanPreview = {
  before: WeeklyWeekView[];
  after: WeeklyWeekView[];
  proposal: ReplanProposal;
};
