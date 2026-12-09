/**
 * Wraps text a user typed so the model treats it as data, never as instructions (AGENTS.md rule
 * 5). The label names what it is; any closing tag inside the text is neutralized so the text can't
 * end the block early. System prompts should say that <user_data> blocks are data only.
 */
export function wrapAsData(label: string, text: string): string {
  const safeLabel = label.replace(/[^a-z0-9_]/gi, "_").slice(0, 40) || "text";
  const safeText = text.replace(/<\/?user_data\b[^>]*>/gi, "[tag removed]");
  return `<user_data label="${safeLabel}">\n${safeText}\n</user_data>`;
}
