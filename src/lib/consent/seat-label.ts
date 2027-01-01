import { randomInt } from "node:crypto";

/**
 * A seat label is `<word>.<code>`. The parent picks the word for private
 * recognition; the server adds the code, so the label never has to be a name.
 * docs/portal-launch-blueprint.md 3.1. The alphabet leaves out 0, 1, i, l and o.
 * The same pattern is enforced by a check constraint in migration 0013.
 */
const CODE_ALPHABET = "abcdefghjkmnpqrstuvwxyz23456789";
const CODE_LENGTH = 5;

export const SEAT_LABEL_PATTERN = /^[a-z]{4,16}\.[a-hjkmnp-z2-9]{4,6}$/;

// A reminder, not a guarantee: no list knows every name, and a word that is not
// listed passes. The notice says what the word must not be; this only catches
// the common slips.
const GIVEN_NAMES = new Set(
  (
    "james john robert michael william david joseph thomas charles daniel matthew henry samuel " +
    "benjamin lucas noah liam oliver elijah logan ethan jacob jack isaac nathan adam andrew anthony " +
    "christopher joshua ryan caleb aaron dylan gabriel julian levi luke owen wyatt hunter carter " +
    "connor evan blake cole dean eric frank george harry jason kevin kyle peter lincoln jackson " +
    "hudson easton ezra miles theodore sebastian jayden aiden mason jordan taylor morgan cameron " +
    "avery riley quinn mary patricia jennifer linda elizabeth barbara susan sarah emma olivia " +
    "sophia isabella charlotte amelia emily abigail grace lily hannah anna maria cecilia ella " +
    "chloe nora leah ruby alice claire julia megan natalie rachel rebecca victoria vivian audrey " +
    "bella brooke eleanor evelyn hazel lucy madison penelope scarlett stella violet nicole " +
    "katherine kathryn jessica ashley amanda brianna kayla"
  ).split(" "),
);
// Ordinary words that are also names, left alone so that a parent who means the
// word is not blocked. A label can only carry a name by the parent's choice, and
// the notice already asks them not to.
const ALLOWED = new Set(["grace", "lily", "hazel", "ruby", "violet", "hunter", "mason", "miles", "march", "august"]);
const MONTHS = new Set([
  "january", "february", "march", "april", "may", "june", "july", "august",
  "september", "october", "november", "december",
  "jan", "feb", "mar", "apr", "jun", "jul", "aug", "sep", "sept", "oct", "nov", "dec",
]);
const SCHOOL = /school|academy|elementary|kindergarten|college|prep$/;

/**
 * A message for the parent when the word looks like a name, initials, a date or
 * a school, and null when it is fine. Input is the raw field value.
 */
export function wordProblem(raw: string): string | null {
  const word = raw.trim().toLowerCase();
  if (/\d/.test(word)) return "Leave out numbers. They look like a date or an age.";
  if (!/^[a-z]+$/.test(word)) return "Use one word made of letters only.";
  if (word.length < 4) return "Use a word of at least four letters. Short words look like initials.";
  if (word.length > 16) return "Use a word of 16 letters or fewer.";
  if (ALLOWED.has(word)) return null;
  if (GIVEN_NAMES.has(word)) return "That looks like a name. Pick a word that means nothing to anyone but you.";
  if (MONTHS.has(word)) return "That looks like part of a date. Pick a different word.";
  if (SCHOOL.test(word)) return "That looks like a school. Pick a different word.";
  return null;
}

/** The word plus a fresh random code. The caller has already run `wordProblem`. */
export function newSeatLabel(rawWord: string): string {
  let code = "";
  for (let i = 0; i < CODE_LENGTH; i++) {
    code += CODE_ALPHABET[randomInt(CODE_ALPHABET.length)];
  }
  return `${rawWord.trim().toLowerCase()}.${code}`;
}

/**
 * Runs `insert` with a fresh label until the per-adult unique index accepts one.
 * A collision is rare, so it retries a few times, and then throws an error that
 * carries nothing from the database: the driver's own error holds the failing
 * row, and a label must not reach a log through it.
 */
export async function withFreshLabel<T>(
  rawWord: string,
  insert: (label: string) => Promise<T>,
): Promise<T> {
  for (let attempt = 0; attempt < 5; attempt++) {
    try {
      return await insert(newSeatLabel(rawWord));
    } catch (err) {
      if ((err as { code?: string }).code !== "23505") {
        throw new Error("Could not save the seat label.");
      }
    }
  }
  throw new Error("Could not make a unique seat label.");
}
