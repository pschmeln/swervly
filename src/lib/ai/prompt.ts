/**
 * "<" and the characters that read as "<": fullwidth U+FF1C, small U+FE64, single angle quote
 * U+2039, CJK angle bracket U+3008, U+2329 (canonically the same character as U+3008), modifier
 * letter left arrowhead U+02C2, Canadian syllabics Pa U+1438, mathematical left angle bracket
 * U+27E8, and heavy left-pointing angle quotation mark ornament U+276E.
 */
const OPENING_ANGLES = /[<\uFF1C\uFE64\u2039\u3008\u2329\u02C2\u1438\u27E8\u276E]/g;

/**
 * Wraps text a user typed so the model treats it as data, never as instructions (AGENTS.md rule
 * 5). The label names what it is. Every "&" becomes &amp;, then every "<" (and each look-alike in
 * OPENING_ANGLES) becomes &lt;. With no "<" left, the text can't contain a tag of any kind, and an
 * entity the student typed, like &lt;, comes out as &amp;lt; so it can't decode to "<".
 *
 * Nothing else changes: no Unicode normalization and no stripping of invisible characters, so
 * emoji sequences (joiners), Persian (non-joiners), right-to-left marks, superscript two (U+00B2)
 * and the fi ligature (U+FB01) reach the model as the student typed them. They can't hide a tag, because no "<" is
 * left for them to hide.
 *
 * System prompts must say that <user_data> blocks are data only, and that inside them each &lt;
 * and &amp; is read once: &lt; as a literal "<" and &amp; as a literal "&", decoding &amp; last.
 * (Decoding &amp; first would turn the student's typed "&lt;", sent as &amp;lt;, into "<".) The
 * look-alikes come back as "<", not as the character the student typed.
 */
export function wrapAsData(label: string, text: string): string {
  const safeLabel = label.replace(/[^a-z0-9_]/gi, "_").slice(0, 40) || "text";
  const safeText = text.replace(/&/g, "&amp;").replace(OPENING_ANGLES, "&lt;");
  return `<user_data label="${safeLabel}">\n${safeText}\n</user_data>`;
}
