/**
 * Resolves a typed ZIP or city to the coarse centroid the "near me" sort uses.
 *
 * Every row is rounded to 0.1 degree, the same precision a co-op publishes its
 * meeting area at (migration 0005), so a typed ZIP is never finer than the data
 * it is compared with. Demo coverage only: production needs the full Census ZCTA
 * set, loaded as a table rather than grown here.
 *
 * @type {readonly (readonly [zip: string, city: string, lat: number, lng: number])[]}
 */
const AREAS = [
  ["78701", "Austin", 30.3, -97.7],
  ["78613", "Cedar Park", 30.5, -97.8],
  ["78664", "Round Rock", 30.5, -97.7],
  ["78626", "Georgetown", 30.6, -97.7],
  ["75252", "North Dallas", 33.0, -96.8],
  ["75024", "Plano", 33.1, -96.8],
  ["76107", "Fort Worth", 32.8, -97.4],
  ["78209", "San Antonio", 29.5, -98.5],
  ["77494", "Katy", 29.8, -95.8],
  ["77002", "Houston", 29.8, -95.4],
];

/**
 * @param {string} query a five-digit ZIP or a city name, as typed
 * @returns {{ lat: number, lng: number, label: string } | null} null when unknown,
 *   so the caller says so rather than inventing a location (docs/portal.md §10)
 */
export function resolveArea(query) {
  const q = query.trim().toLowerCase();
  const row = AREAS.find(([zip, city]) => zip === q || city.toLowerCase() === q);
  return row ? { lat: row[2], lng: row[3], label: row[1] } : null;
}
