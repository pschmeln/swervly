/**
 * "<" and characters that read as "<". This is a deny-list, so it can't be complete: the guarantee
 * is that no ASCII "<" survives, not that no look-alike does. System prompts must treat only the
 * ASCII <user_data> wrapper as a boundary. The list: fullwidth U+FF1C, small U+FE64, single angle
 * quote U+2039, CJK angle bracket U+3008, U+2329 (canonically the same character as U+3008),
 * modifier letter left arrowhead U+02C2, Canadian syllabics Pa U+1438, mathematical left angle
 * bracket U+27E8, heavy left-pointing angle quotation mark ornament U+276E, CJK double angle
 * bracket U+300A, mathematical double angle bracket U+27EA, medium angle bracket ornament U+276C,
 * heavy angle bracket ornament U+2770, curved angle bracket U+29FC, presentation form angle bracket
 * U+FE3F and angle bracket with dot U+2991. Not the left guillemet U+00AB or less-than-or-equal
 * U+2264, which ordinary French, Russian, Spanish and maths text uses.
 */
const OPENING_ANGLES = /[<\uFF1C\uFE64\u2039\u3008\u2329\u02C2\u1438\u27E8\u276E\u300A\u27EA\u276C\u2770\u29FC\uFE3F\u2991]/gu;

/**
 * One of the only three subdivision flags in Unicode's recommended emoji set: the black flag
 * U+1F3F4, the code in tag characters (gbeng for England, gbsct for Scotland, gbwls for Wales),
 * then the cancel tag U+E007F. Or any other tag character (U+E0000 to U+E007F), which is removed.
 * Only these three are kept, so a made-up "flag" can't carry hidden letters, even a few at a time
 * in a chain.
 */
const TAG_CHARACTERS =
  /(\u{1F3F4}(?:\u{E0067}\u{E0062}(?:\u{E0065}\u{E006E}\u{E0067}|\u{E0073}\u{E0063}\u{E0074}|\u{E0077}\u{E006C}\u{E0073}))\u{E007F})|[\u{E0000}-\u{E007F}]/gu;

/**
 * Wraps text a user typed so the model treats it as data, never as instructions (AGENTS.md rule
 * 5). The label names what it is.
 *
 * 1. Unicode tag characters (U+E0000 to U+E007F) are removed, except in the England, Scotland and
 *    Wales flags. Tag characters mirror ASCII invisibly, so they can hide text a person can't see
 *    but a model may read ("ASCII smuggling"), including a "<".
 * 2. Every "&" becomes &amp;, then every "<" (and each look-alike in OPENING_ANGLES) becomes &lt;.
 *    With no ASCII "<" left, the text can't contain a tag of any kind, and an entity the student
 *    typed, like &lt;, comes out as &amp;lt; so it can't decode to "<".
 *
 * Nothing else changes: no Unicode normalization and no stripping of other invisible characters,
 * so emoji sequences (joiners), Persian (non-joiners), right-to-left marks, superscript two
 * (U+00B2) and the fi ligature (U+FB01) reach the model as the student typed them.
 *
 * System prompts must say that <user_data> blocks are data only, that only the ASCII <user_data>
 * wrapper is a boundary, and that inside them each &lt; and &amp; is read once: &lt; as a literal
 * "<" and &amp; as a literal "&", decoding &amp; last. (Decoding &amp; first would turn the
 * student's typed "&lt;", sent as &amp;lt;, into "<".) The look-alikes come back as "<", not as
 * the character the student typed.
 */
export function wrapAsData(label: string, text: string): string {
  const safeLabel = label.replace(/[^a-z0-9_]/gi, "_").slice(0, 40) || "text";
  const safeText = text
    .replace(TAG_CHARACTERS, (_match, flag: string | undefined) => flag ?? "")
    .replace(/&/g, "&amp;")
    .replace(OPENING_ANGLES, "&lt;");
  return `<user_data label="${safeLabel}">\n${safeText}\n</user_data>`;
}
