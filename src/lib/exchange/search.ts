/** Longest query and most words used; the rest is dropped, not an error. */
export const SEARCH_MAX_LENGTH = 80;
const SEARCH_MAX_WORDS = 5;

/** `%word%` for ilike, with the wildcards and the escape character escaped. */
export function likePattern(word: string): string {
  return `%${word.replace(/[\\%_]/g, "\\$&")}%`;
}

/** A query parameter as Next delivers it: a repeated one arrives as an array. Take the first. */
export function firstParam(value: string | string[] | undefined): string | undefined {
  return Array.isArray(value) ? value[0] : value;
}

/**
 * PostgREST `or` filters, one per word, that a listing's title or body must
 * match. Each word is double-quoted so commas and parentheses in user text
 * cannot change the filter, and the value is always a bound parameter.
 */
export function searchFilters(raw: string | string[] | undefined): string[] {
  const first = firstParam(raw);
  const words = (typeof first === "string" ? first : "")
    .normalize("NFKC")
    .replace(/[\p{Cc}\p{Cf}]/gu, " ")
    .slice(0, SEARCH_MAX_LENGTH)
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, SEARCH_MAX_WORDS);
  return words.map((word) => {
    const value = `"${likePattern(word).replace(/[\\"]/g, "\\$&")}"`;
    return `title.ilike.${value},body.ilike.${value}`;
  });
}
