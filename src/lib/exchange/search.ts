/** Longest query and most words used; the rest is dropped, not an error. */
export const SEARCH_MAX_LENGTH = 80;
const SEARCH_MAX_WORDS = 5;

/** `%word%` for ilike, with the wildcards and the escape character escaped. */
export function likePattern(word: string): string {
  return `%${word.replace(/[\\%_]/g, "\\$&")}%`;
}

/**
 * PostgREST `or` filters, one per word, that a listing's title or body must
 * match. Each word is double-quoted so commas and parentheses in user text
 * cannot change the filter, and the value is always a bound parameter.
 */
export function searchFilters(raw: string | undefined): string[] {
  const words = (raw ?? "")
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
