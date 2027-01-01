import { readdirSync } from "node:fs";
import test from "node:test";
import assert from "node:assert/strict";

import { dbHarness, readStripped } from "./helpers.mjs";

/**
 * G01, amendment 1 section 3: the Exchange schema holds only the fields the
 * table allows, no view discloses an account identifier, and no agent code
 * reads the Exchange's bodies or authors. A new column fails here until it is
 * added to the allow-list with a reviewer's approval.
 */

const DB = "allowlist_test";
const { psql, ready: probe, bootstrap } = dbHarness(DB);
const ready = probe();

// Section 3 fields, plus the keys and internal columns the schema needs to
// work. posted_by_account and from_account are the allowed "author account ID".
const ALLOWED = {
  listings: "id category title body state_code region posted_by_account posted_as state expires_at created_at",
  listing_replies: "id listing_id from_account body created_at thread_id",
  // reply_id and on_reply (0010): which reply a report is about; an id and a flag, no content.
  listing_reports: "id listing_id reply_id on_reply reported_by reason resolved_at created_at",
  coop_listings:
    "id slug name state_code region description meeting_day enquiry_ref is_listed created_at " +
    "meeting_area_lat meeting_area_lng meeting_area_radius_mi",
};

const columns = (where) =>
  psql(
    `select table_name || '.' || column_name from information_schema.columns
     where table_schema = 'public' and ${where} order by 1;`,
  )
    .trim()
    .split("\n")
    .filter(Boolean);

test(
  "the Exchange tables hold no column outside the allow-list, and no view shows an account",
  { skip: ready ? false : "no local postgres; set TEST_DATABASE_URL" },
  async (t) => {
    bootstrap();

    await t.test("every Exchange table column is allowed", () => {
      const names = Object.keys(ALLOWED);
      const actual = columns(`table_name in (${names.map((n) => `'${n}'`).join(",")})`);
      const allowed = new Set(
        names.flatMap((table) => ALLOWED[table].split(" ").map((c) => `${table}.${c}`)),
      );
      assert.deepEqual(
        actual.filter((c) => !allowed.has(c)),
        [],
        "a column outside section 3 needs an allow-list entry and a reviewer",
      );
      assert.ok(actual.length > 0);
    });

    await t.test("no view exposes an account or author identifier", () => {
      const views = psql(`select table_name from information_schema.views where table_schema = 'public';`)
        .trim()
        .split("\n");
      assert.ok(views.length >= 2, "the Exchange views must exist");
      const leaked = columns(`table_name in (${views.map((v) => `'${v}'`).join(",")})`).filter((c) =>
        /account|author|owner|user|posted_by|from_|reported_by/.test(c.split(".")[1]),
      );
      assert.deepEqual(leaked, []);
    });
  },
);

// Every route under src/app/api and all agent code, not only the agent
// routes: an agent-facing read can hide behind any handler or helper.
const SURFACE = ["src/app/api", "src/lib/agents"];
const EXCHANGE_TABLES = /\.from\(\s*["'`](listings|listings_v|listing_replies|listing_replies_v|listing_reports)["'`]/;
const OPERATOR_READ = /operator_read_reply|@\/lib\/operator|\/operator\/read-reply|operatorReadReply/;

test("no route or agent code selects from the Exchange tables or reaches the operator read", () => {
  let scanned = 0;
  for (const dir of SURFACE) {
    for (const file of readdirSync(dir, { recursive: true }).filter((f) => /\.tsx?$/.test(f))) {
      const text = readStripped(new URL(`../${dir}/${file}`, import.meta.url));
      assert.ok(!EXCHANGE_TABLES.test(text), `${dir}/${file} selects from an Exchange table`);
      assert.ok(!OPERATOR_READ.test(text), `${dir}/${file} reaches the operator read`);
      scanned++;
    }
  }
  assert.ok(scanned >= 3, "the scan must find the route and agent files");
});

test("the scan patterns catch what they guard", () => {
  assert.ok(EXCHANGE_TABLES.test('await supabase.from("listing_replies").select("body")'));
  assert.ok(EXCHANGE_TABLES.test("db.from('listings_v')"));
  assert.ok(OPERATOR_READ.test('import { operatorReadReply } from "@/lib/operator/read-reply";'));
  assert.ok(OPERATOR_READ.test('supabase.rpc("operator_read_reply", {})'));
  assert.ok(!EXCHANGE_TABLES.test('supabase.from("accounts")'));
});
