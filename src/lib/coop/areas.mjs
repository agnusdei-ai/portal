import zipAreas from "./zip-areas.data.mjs";
import { haversineMiles } from "./geo.mjs";

/**
 * Resolves a typed ZIP or city to the coarse centroid the "near me" sort uses.
 *
 * Covers every US ZIP in the GeoNames postal dump. Each row is already rounded
 * to 0.1 degree, the precision a co-op publishes its meeting area at
 * (migration 0005), so a typed ZIP is never finer than the data it is compared
 * with; a city is the mean of its ZIPs, rounded the same way. Server-only: the
 * table is ~1.2 MB and the query that uses it is stored nowhere.
 *
 * @typedef {{ lat: number, lng: number, city: string, state: string, label: string }} Area
 */

const round = (/** @type {number} */ n) => Math.round(n * 10) / 10;
const norm = (/** @type {string} */ s) => s.toLowerCase().replace(/\./g, "").replace(/\s+/g, " ").trim();
// "St. Louis" and "Saint Louis" are one city; applied to city names only, because "MT" is also Montana.
const ABBREVIATIONS = { st: "saint", ste: "sainte", ft: "fort", mt: "mount" };
const canon = (/** @type {string} */ s) =>
  norm(s).replace(/\b(st|ste|ft|mt)\b/g, (w) => ABBREVIATIONS[/** @type {keyof typeof ABBREVIATIONS} */ (w)]);

/** @type {{ zips: Map<string, Area>, cities: Map<string, Area>, states: Map<string, Set<string>>, names: Map<string, Set<string>> } | undefined} */
let index;

function load() {
  if (index) return index;
  const zips = new Map();
  const sums = new Map();
  for (const row of zipAreas.split("\n")) {
    const [zip, city, state, lat, lng] = row.split("|");
    const area = { lat: Number(lat), lng: Number(lng), city, state, label: `${city}, ${state}` };
    zips.set(zip, area);
    const key = `${canon(city)}|${state}`;
    const sum = sums.get(key) ?? { city, state, lat: 0, lng: 0, n: 0 };
    sum.lat += area.lat;
    sum.lng += area.lng;
    sum.n += 1;
    sums.set(key, sum);
  }
  const cities = new Map();
  const states = new Map();
  const names = new Map();
  for (const [key, s] of sums) {
    cities.set(key, { lat: round(s.lat / s.n), lng: round(s.lng / s.n), city: s.city, state: s.state, label: `${s.city}, ${s.state}` });
    const name = key.split("|")[0];
    names.set(name, (names.get(name) ?? new Set()).add(s.state));
    states.set(s.state, states.get(s.state) ?? new Set());
  }
  index = { zips, cities, states, names };
  return index;
}

/**
 * @param {string} query a ZIP (or ZIP+4), "City", or "City, ST"
 * @returns {Area | null} null when unknown or when a bare city name is shared by
 *   several states (ask with {@link areaChoices}); the caller says so rather
 *   than inventing a location (docs/portal.md §10)
 */
export function resolveArea(query) {
  const { zips, cities, states, names } = load();
  const q = norm(query);
  const zip = /^(\d{5})(-\d{4})?$/.exec(q);
  if (zip) return zips.get(zip[1]) ?? null;

  const whole = canon(q);
  const inStates = names.get(whole);
  if (inStates) {
    return inStates.size === 1 ? (cities.get(`${whole}|${[...inStates][0]}`) ?? null) : null;
  }
  const withState = /^(.+?)(?:\s*,\s*|\s+)([a-z]{2})$/.exec(q);
  if (withState) {
    const state = withState[2].toUpperCase();
    if (states.has(state)) return cities.get(`${canon(withState[1])}|${state}`) ?? null;
  }
  return null;
}

/**
 * The "City, ST" spellings a bare, shared city name could mean.
 * @param {string} query
 * @returns {string[]}
 */
export function areaChoices(query) {
  const { cities, names } = load();
  const q = canon(query);
  const inStates = names.get(q);
  if (!inStates || inStates.size < 2) return [];
  return [...inStates].sort().map((state) => cities.get(`${q}|${state}`)?.label ?? "");
}

/**
 * Cities within `miles` of an area, nearest first, the area's own city always
 * first. Listing regions are free text, so the exchange matches on these names.
 * @param {Area} area
 * @param {number} [miles]
 * @param {number} [max]
 * @returns {string[]}
 */
export function nearbyCities(area, miles = 25, max = 40) {
  const near = [];
  for (const c of load().cities.values()) {
    const d = haversineMiles(area, c);
    if (d <= miles && c.label !== area.label) near.push({ city: c.city, d });
  }
  near.sort((a, b) => a.d - b.d);
  return [area.city, ...near.slice(0, max - 1).map((n) => n.city)];
}
