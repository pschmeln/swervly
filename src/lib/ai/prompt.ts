/** "<" and the look-alikes NFKC leaves alone: single angle quote ‹ and CJK angle bracket 〈. */
const OPENING_ANGLES = /[<\u2039\u3008]/g;

/**
 * Wraps text a user typed so the model treats it as data, never as instructions (AGENTS.md rule
 * 5). The label names what it is. The text is first normalized with NFKC (so fullwidth "＜" and
 * small "﹤" become "<", and U+2329 becomes 〈) and stripped of format characters (\p{Cf}: zero-width
 * spaces and joiners, soft hyphens, byte order marks, bidi controls). Then every "&" becomes &amp;
 * and every "<" (and ‹ or 〈) becomes &lt;, so the text can't contain a tag of any kind, and an
 * entity the student typed, like &lt;, can't decode to "<".
 *
 * System prompts must say that <user_data> blocks are data only, and that inside them &lt; is a
 * literal "<" and &amp; a literal "&".
 */
export function wrapAsData(label: string, text: string): string {
  const safeLabel = label.replace(/[^a-z0-9_]/gi, "_").slice(0, 40) || "text";
  const safeText = text
    .normalize("NFKC")
    .replace(/\p{Cf}/gu, "")
    .replace(/&/g, "&amp;")
    .replace(OPENING_ANGLES, "&lt;");
  return `<user_data label="${safeLabel}">\n${safeText}\n</user_data>`;
}
