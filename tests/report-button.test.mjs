import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const page = readFileSync("src/app/(public)/exchange/[id]/page.tsx", "utf8");

test("the report form posts the listing id and a bounded reason", () => {
  // Rendering it would import the server action (server-only), which the
  // test runner cannot load; assert on the component source instead.
  const form = readFileSync("src/components/exchange/report-form.tsx", "utf8");
  assert.match(form, /name="listing_id" value=\{listingId\}/);
  assert.match(form, /name="reason"[^>]*minLength=\{3\}[^>]*maxLength=\{500\}/);
  assert.match(form, /useActionState\(reportListing/);
});

test("the listing page offers the report form only to a signed-in account", () => {
  assert.match(page, /\{user \? \(\s*<div className="mt-6">\s*<ReportForm listingId=\{listing\.id\} \/>/);
});

test("reportListing stamps the reporter from the session, never from the form", () => {
  const actions = readFileSync("src/lib/exchange/actions.ts", "utf8");
  const body = actions.slice(actions.indexOf("export async function reportListing"));
  assert.match(body, /reported_by: await currentAccountId\(\)/);
  assert.doesNotMatch(body, /formData\.get\("reported_by"\)/);
});
