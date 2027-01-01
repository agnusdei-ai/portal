import test from "node:test";
import assert from "node:assert/strict";

import { dbHarness } from "./helpers.mjs";

// Who reads an owner's answer, and what "both parties keep" does to expiry.
const DB = "reply_threads_test";
const user = (n) => `${n}`.repeat(8) + "-1111-1111-1111-111111111111";
const acct = (n) => `aaaaaaaa-0000-0000-0000-00000000000${n}`;
const [OWNER, FIRST, SECOND, BYSTANDER] = [1, 2, 3, 4];

const { psql, admin, asUser, failure, ready, bootstrap } = dbHarness(DB);
const bodies = (n) => asUser(user(n), "select body from public.listing_replies_v order by created_at, body;").split("\n").filter(Boolean);
const idOf = (body) => psql(`select id from public.listing_replies where body = '${body}';`).trim();

test("replies and their answers", { skip: ready() ? false : "no local postgres; set TEST_DATABASE_URL" }, async (t) => {
  bootstrap();
  for (const n of [OWNER, FIRST, SECOND, BYSTANDER]) {
    psql(`insert into auth.users (id, email) values ('${user(n)}', 'u${n}@test.local');
          insert into public.accounts (id, owner_user_id) values ('${acct(n)}', '${user(n)}');
          insert into public.account_participants (account_id, class) values ('${acct(n)}', 'parent');`);
    asUser(user(n), `insert into public.communication_waivers (account_id, version, sha256) values ('${acct(n)}', 'v1', decode('00', 'hex'));`);
  }
  asUser(user(OWNER), `insert into public.listings (category, title, body, state_code, region, posted_by_account, posted_as)
    values ('materials', 'Latin primer', 'Gently used, one owner.', 'TX', 'Austin', '${acct(OWNER)}', 'parent');`);
  const listing = psql("select id from public.listings;").trim();
  const write = (n, body, extra = "") =>
    `insert into public.listing_replies (listing_id, from_account, body${extra ? ", peer" : ""}) values ('${listing}', '${acct(n)}', '${body}'${extra});`;
  asUser(user(FIRST), write(FIRST, "first asks"));
  asUser(user(SECOND), write(SECOND, "second asks"));
  asUser(user(OWNER), `select public.answer_reply('${idOf("first asks")}', 'answer to first');`);

  await t.test("an answer reaches the person answered and nobody else", () => {
    assert.deepEqual(bodies(FIRST), ["first asks", "answer to first"]);
    assert.deepEqual(bodies(SECOND), ["second asks"]);
    assert.deepEqual(bodies(OWNER), ["first asks", "second asks", "answer to first"]);
    assert.deepEqual(bodies(BYSTANDER), []);
  });

  await t.test("nobody else can write into a thread", () => {
    assert.match(failure(user(SECOND), write(SECOND, "x", `, '${acct(FIRST)}'`)) ?? "", /only the listing owner/);
    assert.match(failure(user(OWNER), write(OWNER, "x", `, '${acct(BYSTANDER)}'`)) ?? "", /only the listing owner/);
    assert.match(failure(user(FIRST), `select public.answer_reply('${idOf("first asks")}', 'x');`) ?? "", /no reply to answer/);
    assert.match(failure(user(BYSTANDER), `select public.keep_thread('${idOf("first asks")}', true);`) ?? "", /no such conversation/);
    assert.match(failure(user(FIRST), "select * from public.thread_keeps;") ?? "", /permission denied/);
  });

  await t.test("a thread outlives 12 months only when both keep it", () => {
    asUser(user(FIRST), `select public.keep_thread('${idOf("first asks")}', true);`);
    asUser(user(OWNER), `select public.keep_thread('${idOf("first asks")}', true);`);
    asUser(user(SECOND), `select public.keep_thread('${idOf("second asks")}', true);`);
    psql("update public.listing_replies set created_at = created_at - interval '13 months';");
    assert.equal(psql("select public.expire_replies();").trim(), "1");
    assert.deepEqual(bodies(OWNER), ["first asks", "answer to first"]);
    asUser(user(FIRST), `select public.keep_thread('${idOf("first asks")}', false);`);
    assert.equal(psql("select public.expire_replies();").trim(), "2");
    assert.match(failure(user(OWNER), "select public.expire_replies();") ?? "", /permission denied/);
  });

  t.after(() => admin(`drop database if exists ${DB} with (force)`));
});
