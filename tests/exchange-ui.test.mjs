import { readFileSync } from "node:fs";
import test from "node:test";
import assert from "node:assert/strict";

import { loadModule } from "./helpers.mjs";

const { reportSchema } = await loadModule(new URL("../src/lib/exchange/schema.ts", import.meta.url));

const read = (path) => readFileSync(path, "utf8");
const ID = "aaaaaaaa-0000-4000-8000-000000000001";

test("a report needs a listing, an optional reply, and a reason of 3 to 500 characters", () => {
  assert.ok(reportSchema.safeParse({ listing_id: ID, reply_id: null, reason: "Asks for payment off the site" }).success);
  assert.ok(reportSchema.safeParse({ listing_id: ID, reply_id: ID, reason: "Spam" }).success);
  assert.ok(!reportSchema.safeParse({ listing_id: ID, reply_id: null, reason: "  a " }).success);
  assert.ok(!reportSchema.safeParse({ listing_id: ID, reply_id: null, reason: "x".repeat(501) }).success);
  assert.ok(!reportSchema.safeParse({ listing_id: "nope", reply_id: null, reason: "Spam" }).success);
});

test("reports are rate limited per account per day and the block is recorded", () => {
  const actions = read("src/lib/exchange/actions.ts");
  const body = actions.slice(actions.indexOf("export async function reportListing("));
  assert.ok(body.includes("DAILY_REPORT_LIMIT"), "reportListing no longer enforces a daily limit");
  assert.ok(body.includes('.eq("reported_by", accountId)'), "the limit must count the caller's own reports");
  assert.ok(/kind: "rate_limit",\s+action: "blocked"/.test(body), "an over-limit report must leave an abuse event");
});

test("a refused report says nothing about rows the reporter cannot see", () => {
  const actions = read("src/lib/exchange/actions.ts");
  const body = actions.slice(actions.indexOf("export async function reportListing("));
  assert.ok(!/error\.message/.test(body), "reportListing must not pass the database message to the reporter");
});

test("the listing page and each inbox reply offer a report form", () => {
  const listing = read("src/app/(public)/exchange/[id]/page.tsx");
  assert.ok(/<ReportForm listingId=\{listing\.id\} \/>/.test(listing));
  assert.ok(listing.includes("!listing.mine"), "an author has no reason to report their own listing");

  const inbox = read("src/app/portal/inbox/page.tsx");
  assert.ok(/<ReportForm listingId=\{conversation\.listingId\} replyId=\{reply\.id\} \/>/.test(inbox));
  assert.ok(inbox.includes("mine ? null"), "a reader does not report their own reply");
});

test("the posting reminder sits beside the attestation checkbox", () => {
  const form = read("src/components/exchange/listing-form.tsx");
  const checkbox = form.indexOf('name="attested"');
  const reminder = form.indexOf("Reminder:");
  assert.ok(reminder > checkbox && reminder - checkbox < 600, "the reminder must follow the checkbox closely");
});

test("report copy promises a saved report and a ticketed read, not a review outcome", () => {
  const form = read("src/components/exchange/report-form.tsx");
  assert.ok(form.includes("Your report is saved."));
  assert.ok(form.includes("ticketed review"));
  assert.ok(!/will review|we will|within/i.test(form), "the copy must not promise a review or its timing");
});
