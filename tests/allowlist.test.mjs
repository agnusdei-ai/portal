import test from "node:test";
import assert from "node:assert/strict";

import { dbHarness } from "./helpers.mjs";

/**
 * Amendment 1 §3: the Exchange holds these fields and no others. A new column
 * needs a row in that table and a reviewer's approval, then an entry here.
 */
const ALLOWED = {
  listings: "id category title body state_code region posted_by_account posted_as state expires_at created_at",
  listing_replies: "id listing_id from_account body created_at",
  listing_reports: "id listing_id reply_id reported_by reason resolved_at created_at",
  // The meeting day and coarse area predate the amendment's table (0001, 0005).
  coop_listings:
    "id slug name state_code region description meeting_day enquiry_ref is_listed created_at " +
    "meeting_area_lat meeting_area_lng meeting_area_radius_mi",
};

const { psql, ready, bootstrap } = dbHarness("allowlist_test");

test("the Exchange schema holds only allow-listed fields", { skip: ready() ? false : "no local postgres" }, () => {
  bootstrap();
  for (const [table, columns] of Object.entries(ALLOWED)) {
    const actual = psql(`select column_name from information_schema.columns
                         where table_schema='public' and table_name='${table}';`).trim().split("\n");
    assert.deepEqual(actual.sort(), columns.split(" ").sort(), table);
  }
});
