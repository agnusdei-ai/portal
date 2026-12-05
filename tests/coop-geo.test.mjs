import { test } from "node:test";
import assert from "node:assert/strict";

import { distanceBand, orderByDistance } from "../src/lib/coop/geo.mjs";
import { areaChoices, nearbyCities, resolveArea } from "../src/lib/coop/areas.mjs";
import zipAreas from "../src/lib/coop/zip-areas.data.mjs";
import { readStripped } from "./helpers.mjs";

/**
 * The "near me" sort happens entirely in the browser: the searcher's
 * coordinates are read on the explicit action, used to order the already
 * delivered list, and dropped (docs/portal.md §7 keeps household geography off
 * the server). These tests exercise the real ordering module — plain JS, so
 * `node --test` imports it with no build step — and pin the component to the
 * same promise structurally.
 */

// One degree of latitude is about 69 miles by the mean Earth radius the
// haversine uses, which anchors the synthetic fixtures to real distances.
const ATLANTA = { lat: 33.749, lng: -84.388 };

function coop(id, lat, lng, radiusMi = null) {
  return {
    id,
    name: `Co-op ${id}`,
    state_code: "GA",
    region: "Metro area",
    meeting_day: "Tuesday",
    description: "A fixture co-operative.",
    meeting_area_lat: lat,
    meeting_area_lng: lng,
    meeting_area_radius_mi: radiusMi,
  };
}

test("haversine agrees with the mean Earth radius", () => {
  const miles = orderByDistance([coop("a", 34.749, -84.388)], ATLANTA)[0].distanceMi;
  assert.ok(Math.abs(miles - 69.1) < 1, `one degree of latitude should be ~69 mi, got ${miles}`);
});

test("orders co-ops by distance to the browser's coordinates", () => {
  const coops = [
    coop("far", 35.749, -84.388), // ~138 mi north
    coop("near", 34.249, -84.388), // ~35 mi north
    coop("here", 33.749, -84.388), // the searcher's own metro
  ];
  const order = orderByDistance(coops, ATLANTA).map(({ coop: c }) => c.id);
  assert.deepEqual(order, ["here", "near", "far"]);
});

test("the caller's list is left untouched", () => {
  const coops = [coop("far", 35.749, -84.388), coop("here", 33.749, -84.388)];
  const snapshot = structuredClone(coops);
  orderByDistance(coops, ATLANTA);
  assert.deepEqual(coops, snapshot);
});

test("co-ops without a published meeting area trail, in their original order", () => {
  const coops = [
    coop("unlisted-1", null, null),
    coop("near", 34.249, -84.388),
    coop("unlisted-2", null, null),
  ];
  const rows = orderByDistance(coops, ATLANTA);
  assert.deepEqual(
    rows.map(({ coop: c }) => c.id),
    ["near", "unlisted-1", "unlisted-2"],
  );
  assert.deepEqual(
    rows.map((r) => r.distanceMi),
    [rows[0].distanceMi, null, null],
  );
});

test("equal distances keep the directory's name order", () => {
  const coops = [
    coop("alpha", 34.249, -84.388),
    coop("beta", 33.249, -84.388), // equal distance, south rather than north
  ];
  const order = orderByDistance(coops, ATLANTA).map(({ coop: c }) => c.id);
  assert.deepEqual(order, ["alpha", "beta"]);
});

test("a centroid without a longitude is not treated as a location", () => {
  const coops = [{ ...coop("half", 34.249, -84.388), meeting_area_lng: null }];
  const [row] = orderByDistance(coops, ATLANTA);
  assert.equal(row.distanceMi, null);
  assert.equal(row.withinArea, null);
});

test("withinArea respects the radius each co-op published", () => {
  const coops = [coop("inside", 34.249, -84.388, 50), coop("outside", 34.249, -84.388, 25)];
  const rows = orderByDistance(coops, ATLANTA);
  assert.equal(rows[0].withinArea, true);
  assert.equal(rows[1].withinArea, false);
});

test("distances render as bands, never as precise figures", () => {
  assert.equal(distanceBand(0.4), "under a mile");
  assert.equal(distanceBand(15), "15–20 mi");
  assert.equal(distanceBand(16.3), "15–20 mi");
  assert.equal(distanceBand(99.9), "95–100 mi");
});

test("the near-me component never transmits or persists coordinates", () => {
  const component = readStripped(
    new URL("../src/components/coops/directory.tsx", import.meta.url),
  );
  for (const banned of [
    "fetch(",
    "XMLHttpRequest",
    "sendBeacon",
    "WebSocket",
    "EventSource",
    "useRouter",
    "router.",
    "localStorage",
    "sessionStorage",
    "indexedDB",
    "document.cookie",
  ]) {
    assert.ok(
      !component.includes(banned),
      `docs/portal.md §7: the near-me control must not use "${banned}" — coordinates are read on the explicit action, sorted in memory, and dropped.`,
    );
  }
});

test("a ZIP, a ZIP+4 and a city with its state all resolve, case and spacing aside", () => {
  const byZip = resolveArea(" 78626 ");
  assert.equal(byZip.label, "Georgetown, TX");
  assert.deepEqual(resolveArea("78626-1234"), byZip);
  const byCity = resolveArea("GEORGETOWN,  tx");
  assert.equal(byCity.label, byZip.label);
  assert.deepEqual(resolveArea("Georgetown TX"), byCity);
});

test("the table covers the whole country, Alaska and Hawaii included", () => {
  const labels = {
    10001: "New York, NY",
    60601: "Chicago, IL",
    90210: "Beverly Hills, CA",
    98101: "Seattle, WA",
    33101: "Miami, FL",
    59401: "Great Falls, MT",
    99501: "Anchorage, AK",
    96813: "Honolulu, HI",
  };
  for (const [zip, label] of Object.entries(labels)) {
    assert.equal(resolveArea(zip)?.label, label, zip);
  }
  assert.ok(zipAreas.split("\n").length > 40000, "expected the full US postal table");
});

test("a city name shared by several states asks which one instead of guessing", () => {
  assert.equal(resolveArea("Springfield"), null);
  assert.ok(areaChoices("springfield").includes("Springfield, IL"));
  assert.equal(resolveArea("Springfield, IL").state, "IL");
  assert.equal(resolveArea("St Louis, MO").city, "Saint Louis");
});

test("a real ZIP the dump lacks resolves to its district, not to nothing", () => {
  // 94632 is an Oakland non-geographic ZIP; the dump has no row for it.
  assert.ok(!zipAreas.includes("94632|"));
  const a = resolveArea("94632");
  assert.equal(a?.state, "CA");
  assert.ok(a && a.lat > 37 && a.lat < 38.5 && a.lng > -123 && a.lng < -121.5);
  assert.equal(resolveArea("94632-1234")?.label, a?.label);
});

test("an unknown ZIP or city resolves to nothing rather than a guessed location", () => {
  assert.equal(resolveArea("00000"), null);
  assert.equal(resolveArea("Atlantis"), null);
  assert.equal(resolveArea(""), null);
  assert.deepEqual(areaChoices("Atlantis"), []);
});

test("no row in the table is finer than a co-op's published metro precision", () => {
  for (const row of zipAreas.split("\n")) {
    const [zip, , , lat, lng] = row.split("|");
    for (const v of [Number(lat), Number(lng)]) {
      assert.equal(Math.round(v * 10) / 10, v, `${zip}: ${v} is finer than 0.1 degree`);
    }
  }
  for (const query of ["Austin, TX", "Dallas, TX", "Boston, MA"]) {
    const { lat, lng } = resolveArea(query);
    for (const v of [lat, lng]) assert.equal(Math.round(v * 10) / 10, v, query);
  }
});

test("nearby cities start with the area's own and stay bounded", () => {
  const austin = resolveArea("78701");
  const near = nearbyCities(austin);
  assert.equal(near[0], "Austin");
  assert.ok(near.includes("Cedar Park"));
  assert.ok(!near.includes("Dallas"));
  assert.ok(nearbyCities(resolveArea("10001")).length <= 40);
});
