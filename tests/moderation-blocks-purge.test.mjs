import test from "node:test";
import assert from "node:assert/strict";

import { dbHarness } from "./helpers.mjs";

const DB = "moderation_blocks_purge_test";
const { psql, asUser, failure, ready, bootstrap } = dbHarness(DB);

const U_AUTHOR = "11111111-1111-1111-1111-111111111111";
const U_REPLIER = "22222222-2222-2222-2222-222222222222";
const U_OTHER = "33333333-3333-3333-3333-333333333333";
const A_AUTHOR = "aaaaaaaa-0000-0000-0000-000000000001";
const A_REPLIER = "aaaaaaaa-0000-0000-0000-000000000002";
const A_OTHER = "aaaaaaaa-0000-0000-0000-000000000003";
const L_LIVE = "bbbbbbbb-0000-0000-0000-000000000001";
const L_OLD = "bbbbbbbb-0000-0000-0000-000000000002";
const L_OLD_REPORTED = "bbbbbbbb-0000-0000-0000-000000000003";
const L_RECENT = "bbbbbbbb-0000-0000-0000-000000000004";

test(
  "blocks refuse later replies without revealing the replier; purge keeps reported and recent listings",
  { skip: ready() ? false : "no local postgres; set TEST_DATABASE_URL" },
  async (t) => {
    bootstrap();
    psql(`
      insert into auth.users (id, email) values ('${U_AUTHOR}','a@t.local'), ('${U_REPLIER}','b@t.local'), ('${U_OTHER}','c@t.local');
      insert into public.accounts (id, owner_user_id) values ('${A_AUTHOR}','${U_AUTHOR}'), ('${A_REPLIER}','${U_REPLIER}'), ('${A_OTHER}','${U_OTHER}');
      insert into public.account_participants (account_id, class) values ('${A_AUTHOR}','parent'), ('${A_REPLIER}','parent'), ('${A_OTHER}','parent');
      insert into public.communication_waivers (account_id, version, sha256)
        values ('${A_AUTHOR}','v1','\\x00'), ('${A_REPLIER}','v1','\\x00'), ('${A_OTHER}','v1','\\x00');
      insert into public.listings (id, category, title, body, state_code, region, posted_by_account, posted_as, expires_at, created_at) values
        ('${L_LIVE}','materials','Live listing','Plenty of detail here.','TX','Austin','${A_AUTHOR}','parent', now() + interval '10 days', now()),
        ('${L_OLD}','materials','Old listing','Plenty of detail here.','TX','Austin','${A_AUTHOR}','parent', now() - interval '90 days', now() - interval '120 days'),
        ('${L_OLD_REPORTED}','materials','Old reported','Plenty of detail here.','TX','Austin','${A_AUTHOR}','parent', now() - interval '90 days', now() - interval '120 days'),
        ('${L_RECENT}','materials','Recently expired','Plenty of detail here.','TX','Austin','${A_AUTHOR}','parent', now() - interval '5 days', now() - interval '35 days');
      insert into public.listing_reports (listing_id, reason) values ('${L_OLD_REPORTED}', 'looks wrong');
    `);

    const reply = (user, account, text) =>
      asUser(user, `insert into public.listing_replies (listing_id, from_account, body) values ('${L_LIVE}','${account}','${text}');`);

    await t.test("before a block, a replier can reply", () => {
      reply(U_REPLIER, A_REPLIER, "Is this still available?");
      assert.equal(asUser(U_AUTHOR, "select count(*) from public.listing_replies_v;"), "1");
    });

    await t.test("the author blocks from a reply id and never sees an account id", () => {
      const replyId = asUser(U_AUTHOR, "select id from public.listing_replies_v;");
      asUser(U_AUTHOR, `select public.block_reply_sender('${replyId}');`);
      assert.equal(asUser(U_AUTHOR, "select count(*) from public.member_blocks;"), "1");
      // The block row names an account, and so is readable only by its blocker.
      assert.equal(asUser(U_REPLIER, "select count(*) from public.member_blocks;"), "0");
      assert.equal(asUser(U_OTHER, "select count(*) from public.member_blocks;"), "0");
    });

    await t.test("a blocked replier is refused, others are not", () => {
      assert.match(failure(U_REPLIER, `insert into public.listing_replies (listing_id, from_account, body) values ('${L_LIVE}','${A_REPLIER}','hello?');`) ?? "", /not taking replies/);
      assert.equal(failure(U_OTHER, `insert into public.listing_replies (listing_id, from_account, body) values ('${L_LIVE}','${A_OTHER}','hello');`), null);
    });

    await t.test("only the listing's author can block from a reply", () => {
      const replyId = asUser(U_REPLIER, "select id from public.listing_replies_v where mine;");
      assert.match(failure(U_REPLIER, `select public.block_reply_sender('${replyId}');`) ?? "", /No such reply/);
      assert.match(failure(U_OTHER, `select public.block_reply_sender('${replyId}');`) ?? "", /No such reply/);
    });

    await t.test("a block can be lifted by its blocker, then replies work again", () => {
      asUser(U_AUTHOR, "delete from public.member_blocks;");
      assert.equal(failure(U_REPLIER, `insert into public.listing_replies (listing_id, from_account, body) values ('${L_LIVE}','${A_REPLIER}','thanks');`), null);
    });

    await t.test("clients cannot call the purge", () => {
      assert.match(failure(U_AUTHOR, "select public.purge_expired_listings();") ?? "", /permission denied/);
    });

    await t.test("purge refuses a retention that would delete live listings", () => {
      assert.match(psql("select 1;") && (() => { try { psql("select public.purge_expired_listings(interval '-30 days');"); return ""; } catch (e) { return String(e.stderr); } })(), /at least one day/);
      assert.match((() => { try { psql("select public.purge_expired_listings(null);"); return ""; } catch (e) { return String(e.stderr); } })(), /at least one day/);
      assert.equal(psql("select count(*) from public.listings where title = 'Live listing';").trim(), "1");
    });

    await t.test("purge removes listings past retention, keeps recent and reported ones", () => {
      const removed = psql("select public.purge_expired_listings(interval '30 days');").trim();
      assert.equal(removed, "1");
      const left = psql("select title from public.listings order by title;").trim().split("\n");
      assert.deepEqual(left, ["Live listing", "Old reported", "Recently expired"]);
    });
  },
);

test(
  "an account-wide moderator role can be granted once, and unlocks the moderator policies",
  { skip: ready() ? false : "no local postgres; set TEST_DATABASE_URL" },
  () => {
    const db = dbHarness("account_wide_roles_test");
    db.bootstrap();
    const MOD = "55555555-5555-5555-5555-555555555555";
    db.psql(`insert into auth.users (id, email) values ('${MOD}','m@t.local');
             insert into public.user_roles (user_id, role) values ('${MOD}','moderator');`);
    assert.equal(db.asUser(MOD, "select public.has_role('moderator');"), "t");
    assert.throws(() => db.psql(`insert into public.user_roles (user_id, role) values ('${MOD}','moderator');`), /duplicate key|unique/);
  },
);
