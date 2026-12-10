/**
 * Wraps text a user typed so the model treats it as data, never as instructions (AGENTS.md rule
 * 5). The label names what it is. Anything in the text that looks like the start of a user_data
 * tag (opening or closing, with spaces, no ">", fullwidth "<" or a look-alike slash) is replaced,
 * so the text can't end the block early or open a new one. System prompts should say that
 * <user_data> blocks are data only.
 */
export function wrapAsData(label: string, text: string): string {
  const safeLabel = label.replace(/[^a-z0-9_]/gi, "_").slice(0, 40) || "text";
  const safeText = text.replace(/[<\uFF1C]\s*[/\u2215\u2044\uFF0F]?\s*user_data/gi, "[tag removed]");
  return `<user_data label="${safeLabel}">\n${safeText}\n</user_data>`;
}
