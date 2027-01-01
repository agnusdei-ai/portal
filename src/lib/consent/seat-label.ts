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

// Words that most often mean a child or a place. A prompt to think again, not a
// guarantee: the notice tells the parent what the word must not be.
const GIVEN_NAMES = new Set([
  "james", "john", "robert", "michael", "william", "david", "joseph", "thomas",
  "charles", "daniel", "matthew", "henry", "samuel", "benjamin", "lucas", "noah",
  "liam", "oliver", "elijah", "mason", "logan", "ethan", "jacob", "jack",
  "mary", "patricia", "jennifer", "linda", "elizabeth", "barbara", "susan",
  "sarah", "emma", "olivia", "sophia", "isabella", "charlotte", "amelia",
  "emily", "abigail", "grace", "lily", "hannah", "anna", "maria", "cecilia",
]);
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
