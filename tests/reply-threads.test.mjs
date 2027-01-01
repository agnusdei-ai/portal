import test from "node:test";
import assert from "node:assert/strict";

import { dbHarness } from "./helpers.mjs";

/**
 * Two-way conversations and closing a listing (0009_reply_threads.sql), run
 * against the real migrations as the `authenticated` role, never the table
 * owner. Skips without TEST_DATABASE_URL rather than pretend.
 */

const DB = "reply_threads_test";

const SELLER = "bbbbbbbb-0000-0000-0000-000000000001";
const BUYER_A = "bbbbbbbb-0000-0000-0000-000000000002";
const BUYER_B = "bbbbbbbb-0000-0000-0000-000000000003";
const USER_SELLER = "11111111-1111-1111-1111-11111111aaaa";
const USER_A = "22222222-2222-2222-2222-22222222aaaa";
const USER_B = "33333333-3333-3333-3333-33333333aaaa";

const { psql: psqlDb, admin, asUser, ready: probe, bootstrap } = dbHarness(DB);
const psql = (sql) => psqlDb(sql);
const ready = probe();

const LISTING = (title) =>
  `insert into public.listings (category, title, body, state_code, region, posted_by_account, posted_as)
   values ('materials', '${title}', 'Third edition, solutions manual included. Pickup or posted materials trade.', 'TX', 'Austin', public.current_account_id(), 'parent')
   returning id;`;

const reply = (listing, body, thread = "null") =>
  `insert into public.listing_replies (listing_id, from_account, body, thread_id)
   values ('${listing}', public.current_account_id(), '${body}', ${thread});`;

const count = (user, where = "true") =>
  asUser(user, `select count(*) from public.listing_replies where ${where};`).trim();

test(
  "each replier has a private thread with the seller, and a closed listing takes no replies",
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
    for (const user of [USER_SELLER, USER_A, USER_B]) {
      asUser(
        user,
        `insert into public.communication_waivers (account_id, version, sha256)
         values (public.current_account_id(), 'test', decode('00', 'hex'));`,
      );
    }

    const L = asUser(USER_SELLER, LISTING("Saxon Algebra kit")).trim();
    asUser(USER_A, reply(L, "Is the kit still available for pickup?"));
    asUser(USER_B, reply(L, "Would you post it to me?"));
    const threadOf = (user, body) =>
      asUser(user, `select thread_id from public.listing_replies where body = '${body}';`).trim();
    const A_THREAD = threadOf(USER_A, "Is the kit still available for pickup?");
    const B_THREAD = threadOf(USER_B, "Would you post it to me?");

    await t.test("each replier starts a separate thread, keyed by their first reply", () => {
      assert.notEqual(A_THREAD, B_THREAD);
      asUser(USER_A, reply(L, "I can collect on Saturday."));
      assert.equal(threadOf(USER_A, "I can collect on Saturday."), A_THREAD);
    });

    await t.test("the seller answers inside a thread, and only that replier sees the answer", () => {
      asUser(USER_SELLER, reply(L, "Saturday morning works for me.", `'${A_THREAD}'`));
      assert.equal(count(USER_A, "body like 'Saturday morning%'"), "1", "the replier must see the answer");
      assert.equal(count(USER_B, "body like 'Saturday morning%'"), "0", "another replier must not");
      assert.equal(count(USER_B), "1", "a replier sees only their own thread");
      assert.equal(count(USER_SELLER), "4", "the seller sees every thread on their listing");
    });

    await t.test("a replier cannot write into someone else's thread", () => {
      asUser(USER_B, reply(L, "Trying another thread.", `'${A_THREAD}'`));
      assert.equal(threadOf(USER_B, "Trying another thread."), B_THREAD);
      assert.equal(count(USER_A, "body = 'Trying another thread.'"), "0");
    });

    await t.test("the seller cannot start a thread, or answer one that does not exist", () => {
      assert.throws(
        () => asUser(USER_SELLER, reply(L, "Talking to myself.")),
        /author answers inside a thread/,
      );
      assert.throws(
        () => asUser(USER_SELLER, reply(L, "Unknown thread.", `'${crypto.randomUUID()}'`)),
        /author answers inside a thread/,
      );
      const OWN = asUser(
        USER_SELLER,
        `select id from public.listing_replies where body = 'Saturday morning works for me.';`,
      ).trim();
      assert.throws(
        () => asUser(USER_SELLER, reply(L, "Answering my own answer.", `'${OWN}'`)),
        /author answers inside a thread/,
      );
    });

    await t.test("the view names the thread and discloses no account", () => {
      const columns = asUser(
        USER_A,
        `select column_name from information_schema.columns
         where table_name = 'listing_replies_v' order by ordinal_position;`,
      )
        .trim()
        .split("\n");
      assert.ok(columns.includes("thread_id"));
      assert.ok(!columns.some((c) => /account/.test(c)), `an account column leaked: ${columns}`);
    });

    await t.test("only the author closes their listing, and the caller's own only", () => {
      assert.equal(asUser(USER_A, `select public.close_my_listings('${L}');`).trim(), "0");
      assert.equal(asUser(USER_SELLER, `select state from public.listings where id = '${L}';`).trim(), "active");

      const OTHER = asUser(USER_A, LISTING("Art supplies lot")).trim();
      assert.equal(asUser(USER_SELLER, `select public.close_my_listings('${OTHER}');`).trim(), "0");
      assert.equal(asUser(USER_SELLER, `select public.close_my_listings('${L}');`).trim(), "1");
      assert.equal(asUser(USER_SELLER, `select state from public.listings where id = '${L}';`).trim(), "withdrawn");
      assert.equal(psql(`select state from public.listings where id = '${OTHER}';`).trim(), "active");
    });

    await t.test("a closed listing takes no replies, from anyone", () => {
      assert.throws(() => asUser(USER_A, reply(L, "Too late?")), /closed or has expired/);
      assert.throws(
        () => asUser(USER_SELLER, reply(L, "One more thing.", `'${A_THREAD}'`)),
        /closed or has expired/,
      );
    });

    await t.test("an expired listing takes no replies", () => {
      const E = asUser(USER_SELLER, LISTING("Old workbook")).trim();
      psql(`update public.listings set expires_at = now() - interval '1 day' where id = '${E}';`);
      assert.throws(() => asUser(USER_A, reply(E, "Still there?")), /closed or has expired/);
    });

    t.after(() => {
      admin(`drop database if exists ${DB} with (force)`);
    });
  },
);
