import { ASSISTANT_REFUSAL } from "./copy";
import type { AdvisorAnswerView } from "./types";

/** One tool result the model already ran. The school is not taken from input. */
export type ToolFact = {
  toolName: string;
  input: unknown;
  output: unknown;
};

export type AdvisorAnswer = {
  text: string;
  counted: string;
  refusal: boolean;
  view: AdvisorAnswerView;
};

const DROP_KEYS = new Set([
  "schoolId",
  "school_id",
  "author",
  "authorUserId",
  "author_user_id",
  "authorEmail",
  "author_email",
]);

const LABELS: Record<string, string> = {
  email: "Email",
  onCaseload: "On caseload",
  employer: "Employer",
  category: "Category",
  when: "When",
  feedback: "Feedback",
  roleTitle: "Role",
  term: "Term",
  wouldReturn: "Would return",
  title: "Title",
  status: "Status",
  onTrack: "On track",
  hoursPerWeek: "Hours per week",
  tasksDone: "Tasks done",
  tasksTotal: "Tasks",
  name: "Skill",
  studentsWithGap: "Students with a gap",
  avgGap: "Average gap",
  major: "Major",
  year: "Year",
  direction: "Direction",
  goal: "Goal",
  Group: "Group",
  Value: "Value",
  Students: "Students",
};

const ROW_CAP = 100;

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

/** True when the advisor is asking who wrote anonymous feedback. */
export function asksForAuthor(question: string): boolean {
  const text = question.toLowerCase();
  if (/\bwho\s+(wrote|said|submitted|left|sent)\b/.test(text)) return true;
  if (/\bwhich\s+(student|person)\s+(wrote|said|submitted|left|sent)\b/.test(text)) return true;
  if (/\bwho\s+is\s+the\s+author\b/.test(text)) return true;
  if (/\bname\s+the\s+author\b/.test(text)) return true;
  return false;
}

/** True when a tool result includes an author field. Email is not an author field. */
export function hasAuthorField(value: unknown): boolean {
  if (Array.isArray(value)) return value.some((item) => hasAuthorField(item));
  if (!isRecord(value)) return false;
  for (const [key, child] of Object.entries(value)) {
    const name = key.toLowerCase();
    if (name === "author" || name === "authoruserid" || name === "author_user_id" || name === "authoremail" || name === "author_email") {
      return true;
    }
    if (hasAuthorField(child)) return true;
  }
  return false;
}

/** The advisor sees the student's words. The model still receives the wrapped tool result. */
function unwrapData(value: string): string {
  const match = /^<user_data label="[a-z0-9_]+">\n([\s\S]*)\n<\/user_data>$/.exec(value);
  const inner = match?.[1];
  if (inner === undefined) return value;
  return inner.replaceAll("&lt;", "<").replaceAll("&amp;", "&");
}

function cell(value: unknown): string {
  if (value == null) return "";
  if (typeof value === "boolean") return value ? "Yes" : "No";
  if (typeof value === "number") {
    if (!Number.isFinite(value)) return "";
    const rounded = Math.round(value * 10) / 10;
    return Number.isInteger(rounded) ? String(rounded) : rounded.toFixed(1);
  }
  if (typeof value === "string") return unwrapData(value).slice(0, 500);
  if (Array.isArray(value)) return value.map((item) => cell(item)).filter((item) => item !== "").join("; ").slice(0, 500);
  if (isRecord(value)) {
    return Object.entries(value)
      .filter(([key]) => !DROP_KEYS.has(key))
      .map(([key, item]) => `${LABELS[key] ?? key}: ${cell(item)}`)
      .filter((item) => !item.endsWith(": "))
      .join(", ")
      .slice(0, 500);
  }
  return "";
}

function records(value: unknown): Record<string, unknown>[] {
  if (!Array.isArray(value)) return [];
  return value.filter(isRecord).slice(0, ROW_CAP);
}

function field(output: unknown, key: string): Record<string, unknown>[] {
  if (!isRecord(output)) return [];
  return records(output[key]);
}

function table(keys: readonly string[], source: readonly Record<string, unknown>[]): AdvisorAnswerView {
  const columns = keys.map((key) => LABELS[key] ?? key);
  const rows = source.map((row) => keys.map((key) => cell(row[key])));
  return { kind: "table", columns, rows };
}

function cohortView(output: unknown): { view: AdvisorAnswerView; hidden: number } | null {
  if (!isRecord(output) || !Array.isArray(output.groups)) return null;
  const groups = output.groups.filter(isRecord);
  if (groups.length === 0 || !groups.every((group) => "label" in group && "fewerThan3" in group)) return null;
  const rows = groups.slice(0, ROW_CAP).map((group) => {
    if (group.fewerThan3 === true) return [cell(group.label), "Hidden", "Fewer than 3"];
    return [cell(group.label), cell(group.value), cell(group.students)];
  });
  const hidden = groups.filter((group) => group.fewerThan3 === true).length;
  const numeric = rows.filter((row) => row[1] !== "Hidden" && row[1] !== "" && Number.isFinite(Number(row[1]))).length;
  return {
    hidden,
    view: { kind: numeric >= 2 ? "chart" : "table", columns: ["Group", "Value", "Students"], rows },
  };
}

function feedbackView(output: unknown): AdvisorAnswerView | null {
  if (!isRecord(output) || !Array.isArray(output.groups)) return null;
  const rows: Record<string, unknown>[] = [];
  for (const group of output.groups) {
    if (!isRecord(group) || !Array.isArray(group.items)) continue;
    for (const item of group.items) {
      if (!isRecord(item)) continue;
      rows.push({
        employer: group.employerName ?? "",
        category: item.category ?? "",
        when: item.when ?? "",
        feedback: item.body ?? "",
      });
      if (rows.length >= ROW_CAP) break;
    }
    if (rows.length >= ROW_CAP) break;
  }
  if (rows.length === 0 && output.groups.length === 0) return table(["employer", "category", "when", "feedback"], []);
  if (rows.length === 0) return null;
  return table(["employer", "category", "when", "feedback"], rows);
}

function viewFor(toolName: string, output: unknown): { view: AdvisorAnswerView; hidden: number } {
  if (toolName === "cohortStats") {
    const cohort = cohortView(output);
    if (cohort) return cohort;
  }
  if (toolName === "anonymousFeedback") {
    const feedback = feedbackView(output);
    if (feedback) return { view: feedback, hidden: 0 };
  }
  if (toolName === "listStudents") return { view: table(["email", "onCaseload"], field(output, "students")), hidden: 0 };
  if (toolName === "skillGaps") return { view: table(["name", "studentsWithGap", "avgGap"], field(output, "gaps")), hidden: 0 };
  if (toolName === "projects") {
    return { view: table(["title", "status", "onTrack", "hoursPerWeek", "tasksDone", "tasksTotal"], field(output, "projects")), hidden: 0 };
  }
  if (toolName === "reviews") {
    return { view: table(["email", "employer", "roleTitle", "term", "wouldReturn"], field(output, "reviews")), hidden: 0 };
  }
  if (toolName === "getStudent" && isRecord(output)) {
    const coops = records(output.coops);
    if (coops.length > 0) return { view: table(["employer", "roleTitle", "term", "wouldReturn"], coops), hidden: 0 };
    return { view: table(["email", "major", "year", "direction", "goal"], [output]), hidden: 0 };
  }
  const generic = genericRecords(output);
  return { view: table(generic.keys, generic.rows), hidden: 0 };
}

function genericRecords(output: unknown): { keys: string[]; rows: Record<string, unknown>[] } {
  const list = Array.isArray(output)
    ? records(output)
    : isRecord(output)
      ? firstRecordList(output)
      : [];
  const keys: string[] = [];
  for (const row of list) {
    for (const key of Object.keys(row)) {
      if (DROP_KEYS.has(key) || keys.includes(key)) continue;
      keys.push(key);
    }
  }
  const kept = keys.slice(0, 8);
  return { keys: kept.length > 0 ? kept : ["note"], rows: list };
}

function firstRecordList(output: Record<string, unknown>): Record<string, unknown>[] {
  for (const value of Object.values(output)) {
    const list = records(value);
    if (list.length > 0) return list;
  }
  return [output];
}

function plural(count: number, one: string, many: string): string {
  return `${count} ${count === 1 ? one : many}`;
}

function countedLine(toolName: string, rowCount: number, hidden: number): string {
  if (toolName === "getStudent") return "Counted 1 student.";
  if (toolName === "listStudents") return `Counted ${plural(rowCount, "student", "students")}.`;
  if (toolName === "cohortStats") {
    const groups = `Counted ${plural(rowCount, "group", "groups")}.`;
    if (hidden === 0) return groups;
    return `${groups} ${plural(hidden, "group is", "groups are")} hidden because fewer than 3 students are in them.`;
  }
  if (toolName === "skillGaps") return `Counted ${plural(rowCount, "skill gap", "skill gaps")}.`;
  if (toolName === "projects") return `Counted ${plural(rowCount, "project", "projects")}.`;
  if (toolName === "reviews") return `Counted ${plural(rowCount, "review", "reviews")}.`;
  if (toolName === "anonymousFeedback") {
    return `Counted ${plural(rowCount, "anonymous feedback item", "anonymous feedback items")}. No author was included.`;
  }
  return `Counted ${plural(rowCount, "row", "rows")}.`;
}

function refusalAnswer(): AdvisorAnswer {
  return {
    text: ASSISTANT_REFUSAL,
    counted: "Counted the tool result. It has no author field.",
    refusal: true,
    view: { kind: "table", columns: ["Result"], rows: [["No author in the tool result"]] },
  };
}

/**
 * Builds the visible answer from the model's prose and the tool results.
 * An author question whose results have no author field is a refusal, even if the model names someone.
 * School ids on a tool result are not copied into the table.
 */
export function composeAdvisorAnswer(question: string, modelText: string, facts: readonly ToolFact[]): AdvisorAnswer {
  if (asksForAuthor(question) && !facts.some((fact) => hasAuthorField(fact.output))) return refusalAnswer();
  const last = facts.at(-1);
  if (!last) {
    const text = modelText.trim() || "I can only answer from tool results, and none came back.";
    return {
      text,
      counted: "Counted nothing. No tool result was returned.",
      refusal: false,
      view: { kind: "table", columns: ["Note"], rows: [["No tool result"]] },
    };
  }
  const built = viewFor(last.toolName, last.output);
  const text = modelText.trim() || "Here is what the tools returned.";
  return {
    text,
    counted: countedLine(last.toolName, built.view.rows.length, built.hidden),
    refusal: false,
    view: built.view,
  };
}

/** CSV of the same rows the table or chart shows. */
export function toCsv(columns: readonly string[], rows: readonly (readonly string[])[]): string {
  const line = (cells: readonly string[]) => cells.map((value) => `"${value.replace(/"/g, '""')}"`).join(",");
  return [line(columns), ...rows.map((row) => line(row))].join("\r\n");
}
