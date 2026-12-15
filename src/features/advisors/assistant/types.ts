/** What the assistant page shows for one answer. Rows are the CSV as well as the table or chart. */
export type AdvisorAnswerView = {
  kind: "table" | "chart";
  columns: string[];
  rows: string[][];
};

export type AdvisorChatMessageView = {
  id: string;
  role: "user" | "assistant";
  text: string;
  counted: string | null;
  view: AdvisorAnswerView | null;
};

export type AdvisorChatSnapshot = {
  threadId: string | null;
  messages: AdvisorChatMessageView[];
};
