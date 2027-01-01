import test from "node:test";
import assert from "node:assert/strict";

import { POSTING_REMINDER } from "@/lib/exchange/schema";
import { dbHarness, readStripped } from "./helpers.mjs";

const source = (path) => readStripped(new URL(`../src/${path}`, import.meta.url));

test("every free-text field carries the posting reminder", () => {
  assert.match(POSTING_REMINDER, /child's name, school, address, or phone number/);
  for (const form of ["listing-form", "reply-form", "report-form"]) {
    assert.match(source(`components/exchange/${form}.tsx`), /hint=\{[^}]*POSTING_REMINDER/, form);
  }
});

test("listings and replies can be reported where they are shown", () => {
  assert.match(source("app/(public)/exchange/[id]/page.tsx"), /<ReportForm listingId=/);
  assert.match(source("app/portal/inbox/page.tsx"), /<ReportForm [^>]*replyId=/);
});

const { psql, asUser, failure, ready, bootstrap } = dbHarness("exchange_ui_test");
const [OWNER, STRANGER] = ["11111111-1111-1111-1111-111111111111", "33333333-3333-3333-3333-333333333333"];
const ACC = "aaaaaaaa-0000-0000-0000-000000000001";
const LISTING = "bbbbbbbb-0000-0000-0000-000000000001";

test("only someone who can see a reply may report it", { skip: ready() ? false : "no local postgres" }, () => {
  bootstrap();
  psql(`insert into auth.users (id) values ('${OWNER}'), ('${STRANGER}');
        insert into public.accounts (id, owner_user_id) values ('${ACC}','${OWNER}');
        insert into public.account_participants (account_id, class) values ('${ACC}','parent');
        insert into public.communication_waivers (account_id, version, sha256) values ('${ACC}','v1','\\x00');
        insert into public.listings (id, category, title, body, state_code, region, posted_by_account, posted_as)
          values ('${LISTING}','materials','Synthetic set','Synthetic listing text.','TX','North','${ACC}','parent');
        insert into public.listing_replies (listing_id, from_account, body) values ('${LISTING}','${ACC}','synthetic reply');`);
  const reply = psql("select id from public.listing_replies;").trim();
  const report = `insert into public.listing_reports (listing_id, reply_id, reason) values ('${LISTING}','${reply}','synthetic');`;

  assert.match(failure(STRANGER, report), /row-level security/);
  asUser(OWNER, report.replace("reason)", "reason, reported_by)").replace("'synthetic')", `'synthetic','${ACC}')`));
});
