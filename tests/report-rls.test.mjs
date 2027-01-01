import test from "node:test";
import assert from "node:assert/strict";

import { dbHarness } from "./helpers.mjs";

/**
 * Reporting a listing or a reply (0010_report_reply.sql), as the
 * `authenticated` role. Skips without TEST_DATABASE_URL rather than pretend.
 */

const DB = "report_reply_test";

const SELLER = "cccccccc-0000-0000-0000-000000000001";
const BUYER_A = "cccccccc-0000-0000-0000-000000000002";
const BUYER_B = "cccccccc-0000-0000-0000-000000000003";
const USER_SELLER = "11111111-1111-1111-1111-11111111cccc";
const USER_A = "22222222-2222-2222-2222-22222222cccc";
const USER_B = "33333333-3333-3333-3333-33333333cccc";

const { psql, asUser, failure, ready: probe, bootstrap } = dbHarness(DB);
const ready = probe();

const report = (listing, reply = "null", who = "public.current_account_id()") =>
  `insert into public.listing_reports (listing_id, reply_id, on_reply, reported_by, reason)
   values ('${listing}', ${reply}, ${reply !== "null"}, ${who}, 'Asks for payment off the site');`;

test(
  "a report is allowed only against a listing or reply the reporter can see",
  { skip: ready ? false : "no local postgres; set TEST_DATABASE_URL" },
  async (t) => {
    bootstrap();
    psql(
      `insert into auth.users (id, email) values
         ('${USER_SELLER}', 's@test.local'), ('${USER_A}', 'a@test.local'), ('${USER_B}', 'b@test.local');
       insert into public.accounts (id, owner_user_id) values
         ('${SELLER}', '${USER_SELLER}'), ('${BUYER_A}', '${USER_A}'), ('${BUYER_B}', '${USER_B}');
       insert into public.account_participants (account_id, class) values
         ('${SELLER}', 'parent'), ('${BUYER_A}', 'parent'), ('${BUYER_B}', 'parent');`,
    );
    for (const user of [USER_SELLER, USER_A]) {
      asUser(
        user,
        `insert into public.communication_waivers (account_id, version, sha256)
         values (public.current_account_id(), 'test', decode('00', 'hex'));`,
      );
    }
    const listing = (title) =>
      asUser(
        USER_SELLER,
        `insert into public.listings (category, title, body, state_code, region, posted_by_account, posted_as)
         values ('materials', '${title}', 'Third edition, solutions manual included.', 'TX', 'Austin', public.current_account_id(), 'parent')
         returning id;`,
      ).trim();
    const L = listing("Saxon Algebra kit");
    const OTHER = listing("Latin primer");
    asUser(
      USER_A,
      `insert into public.listing_replies (listing_id, from_account, body)
       values ('${L}', public.current_account_id(), 'Is the kit still available?');`,
    );
    const R = asUser(USER_A, "select id from public.listing_replies;").trim();
    const reports = () => psql("select count(*) from public.listing_reports;").trim();

    await t.test("anyone signed in can report a visible listing", () => {
      asUser(USER_B, report(L));
      assert.equal(reports(), "1");
    });

    await t.test("the listing's author can report a reply they can see", () => {
      asUser(USER_SELLER, report(L, `'${R}'`));
      assert.equal(reports(), "2");
    });

    await t.test("a reply cannot be reported by someone who cannot see it", () => {
      assert.match(failure(USER_B, report(L, `'${R}'`)), /row-level security/);
      assert.equal(reports(), "2");
    });

    await t.test("a reply cannot be filed under a different listing", () => {
      assert.match(failure(USER_SELLER, report(OTHER, `'${R}'`)), /foreign key|violates/);
    });

    await t.test("a report is always attributed to the caller", () => {
      assert.match(failure(USER_B, report(L, "null", "null")), /row-level security/);
      assert.match(failure(USER_B, report(L, "null", `'${SELLER}'`)), /row-level security/);
    });

    await t.test("a closed listing cannot be reported by someone with no part in it", () => {
      psql(`update public.listings set state = 'withdrawn' where id = '${OTHER}';`);
      assert.match(failure(USER_B, report(OTHER)), /row-level security/);
    });

    await t.test("the same target cannot be reported twice by one account", () => {
      assert.match(failure(USER_B, report(L)), /duplicate key|unique/);
      assert.match(failure(USER_SELLER, report(L, `'${R}'`)), /duplicate key|unique/);
    });

    await t.test("a reporter cannot read reports back", () => {
      assert.match(failure(USER_B, "select reported_by from public.listing_reports;"), /permission denied/);
    });

    await t.test("a replier and the author can still report a reply after the listing closes", () => {
      asUser(USER_A, report(L)); // the replier's own report about the listing, filed while it was open
      const S1 = asUser(
        USER_SELLER,
        `insert into public.listing_replies (listing_id, from_account, body, thread_id)
         values ('${L}', public.current_account_id(), 'Yes, come by.', '${R}') returning id;`,
      ).trim();
      const R3 = asUser(
        USER_A,
        `insert into public.listing_replies (listing_id, from_account, body)
         values ('${L}', public.current_account_id(), 'Can you ship it?') returning id;`,
      ).trim();
      psql(`update public.listings set state = 'withdrawn', expires_at = now() - interval '1 day' where id = '${L}';`);
      assert.equal(asUser(USER_A, `select count(*) from public.listings where id = '${L}';`).trim(), "0");

      const before = Number(reports());
      asUser(USER_A, report(L, `'${S1}'`));
      asUser(USER_SELLER, report(L, `'${R3}'`));
      assert.equal(Number(reports()), before + 2);
      assert.match(failure(USER_B, report(L, `'${S1}'`)), /row-level security/);
    });

    await t.test("deleting a reply keeps the report, even beside a report about the listing", () => {
      const before = reports();
      psql(`delete from public.listing_replies where thread_id = '${R}';`);
      assert.equal(reports(), before);
      assert.equal(
        psql("select count(*) from public.listing_reports where reply_id is null and on_reply;").trim(),
        "3",
      );
    });

    await t.test("on_reply must agree with reply_id, so the one-report-per-target indexes cannot be skipped", () => {
      const mismatch = (reply, flag) =>
        `insert into public.listing_reports (listing_id, reply_id, on_reply, reported_by, reason)
         values ('${L}', ${reply}, ${flag}, public.current_account_id(), 'Mismatched flag');`;
      assert.match(failure(USER_SELLER, mismatch("null", "true")), /row-level security/);
      assert.match(failure(USER_SELLER, mismatch(`'${R}'`, "false")), /row-level security/);
    });
  },
);
