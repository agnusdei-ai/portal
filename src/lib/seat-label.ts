/**
 * The opaque seat label, <parent-word>.<code> (DECISIONS.md). Imported by the
 * notice form as well as the server action, so no Node-only imports.
 */
export const SEAT_WORD = /^[a-z]{2,20}$/;

// No look-alike characters: 0/o, 1/l/i.
const ALPHABET = "abcdefghjkmnpqrstuvwxyz23456789";
const CODE_LENGTH = 4;

export function seatLabel(word: string): string {
  const random = crypto.getRandomValues(new Uint32Array(CODE_LENGTH));
  const code = Array.from(random, (n) => ALPHABET[n % ALPHABET.length]).join("");
  return `${word}.${code}`;
}

const COMMON_GIVEN_NAMES = new Set(
  (
    "abigail alexander alice amelia andrew anna anthony ava benjamin caleb catherine cecilia " +
    "charles charlotte chloe christian claire daniel david eleanor elena eli elijah elizabeth " +
    "ella emily emma ethan evelyn francis gabriel grace hannah harper henry isaac isabella jack " +
    "jacob james john joseph joshua julia leah leo liam lillian lily lucas lucy luke madison " +
    "maria mary mason matthew mia michael nathan noah nora olivia owen paul peter rachel rose " +
    "ruth samuel sarah sebastian sofia sophia stella teresa theodore thomas victoria william " +
    "zoe"
  ).split(" "),
);

/** Why a word may identify a child, or null. A warning to the parent, not a block. */
export function wordWarning(input: string): string | null {
  const word = input.trim().toLowerCase();
  if (!word) return null;
  if (/\d/.test(word)) return "Numbers can reveal a birth date.";
  if (/^([a-z]\.?){1,3}$/.test(word)) return "A very short word can read as initials.";
  if (/school|academy|college|elementary|saint/.test(word)) return "This can reveal a school.";
  if (COMMON_GIVEN_NAMES.has(word)) return "This looks like a given name.";
  return null;
}
