import test from "node:test";
import assert from "node:assert/strict";
import { dbHarness } from "./helpers.mjs";

const { psql, asUser, failure, ready, bootstrap } = dbHarness("reply_threads_test");
const U_A = "11111111-1111-1111-1111-111111111111"; // author
const U_B = "22222222-2222-2222-2222-222222222222"; // replier 1
const U_C = "33333333-3333-3333-3333-333333333333"; // replier 2
const U_D = "44444444-4444-4444-4444-444444444444"; // bystander
const A = "aaaaaaaa-0000-0000-0000-000000000001";
const B = "aaaaaaaa-0000-0000-0000-000000000002";
const C = "aaaaaaaa-0000-0000-0000-000000000003";
const D = "aaaaaaaa-0000-0000-0000-000000000004";
const L = "bbbbbbbb-0000-0000-0000-000000000001";

const reply = (listing, from, body, thread = "") =>
  `insert into public.listing_replies (listing_id, from_account, body${thread ? ", thread_id" : ""}) values ('${listing}','${from}','${body}'${thread ? `,'${thread}'` : ""});`;

test("reply threads: one per replier, the author's answer reaches only that replier", { skip: ready() ? false : "no local postgres; set TEST_DATABASE_URL" }, async (t) => {
  bootstrap();
  psql(`
    insert into auth.users (id, email) values ('${U_A}','a@t'),('${U_B}','b@t'),('${U_C}','c@t'),('${U_D}','d@t');
    insert into public.accounts (id, owner_user_id) values ('${A}','${U_A}'),('${B}','${U_B}'),('${C}','${U_C}'),('${D}','${U_D}');
    insert into public.account_participants (account_id, class) values ('${A}','parent'),('${B}','parent'),('${C}','parent'),('${D}','parent');
    insert into public.communication_waivers (account_id, version, sha256) values ('${A}','v1','\\x00'),('${B}','v1','\\x00'),('${C}','v1','\\x00'),('${D}','v1','\\x00');
    insert into public.listings (id, category, title, body, state_code, region, posted_by_account, posted_as)
      values ('${L}','materials','A listing','A body with enough text.','TX','Austin','${A}','parent');
  `);

  let threadB;
  await t.test("each replier gets one thread, reused on later replies", () => {
    asUser(U_B, reply(L, B, "B first"));
    asUser(U_B, reply(L, B, "B second"));
    asUser(U_C, reply(L, C, "C first"));
    assert.equal(asUser(U_A, "select count(distinct thread_id) from public.listing_replies_v;"), "2");
    threadB = asUser(U_B, "select distinct thread_id from public.listing_replies_v;");
    assert.match(threadB, /^[0-9a-f-]{36}$/);
  });

  await t.test("the author answers a thread; that replier sees it, the other does not", () => {
    assert.equal(failure(U_A, reply(L, A, "Yes, still here", threadB)), null);
    assert.deepEqual(asUser(U_B, "select body from public.listing_replies_v order by created_at;").split("\n"), ["B first", "B second", "Yes, still here"]);
    assert.equal(asUser(U_C, "select count(*) from public.listing_replies_v;"), "1");
    assert.equal(asUser(U_D, "select count(*) from public.listing_replies_v;"), "0");
    assert.equal(asUser(U_A, "select count(*) from public.listing_replies_v;"), "4");
  });

  await t.test("a client cannot choose someone else's thread", () => {
    // C names B's thread id: the trigger overwrites it with C's own.
    asUser(U_C, reply(L, C, "C tries the other thread", threadB));
    assert.equal(asUser(U_B, "select count(*) from public.listing_replies_v;"), "3");
    assert.equal(asUser(U_C, "select count(*) from public.listing_replies_v;"), "2");
  });

  await t.test("the author must name a real thread of that listing", () => {
    assert.match(failure(U_A, reply(L, A, "x", "cccccccc-9999-0000-0000-000000000009")) ?? "", /No such conversation/);
  });

  await t.test("thread columns stay hidden except the opaque key", () => {
    assert.match(failure(U_B, "select thread_account from public.listing_replies;") ?? "", /permission denied/);
    assert.match(failure(U_B, "select from_account from public.listing_replies_v;") ?? "", /column|does not exist|permission/);
  });

  await t.test("blocking a replier stops the author's answers in that thread too", () => {
    const replyId = asUser(U_A, "select id from public.listing_replies_v where not mine order by created_at limit 1;");
    asUser(U_A, `select public.block_reply_sender('${replyId}');`);
    assert.match(failure(U_B, reply(L, B, "still there?")) ?? "", /not taking replies/);
    assert.match(failure(U_A, reply(L, A, "one more", threadB)) ?? "", /not taking replies/);
  });
});

test("round-3 fixes: concurrency, clocks, receiving side, block from any row", { skip: ready() ? false : "no local postgres; set TEST_DATABASE_URL" }, async (t) => {
  bootstrap();
  psql(`
    insert into auth.users (id, email) values ('${U_A}','a@t'),('${U_B}','b@t');
    insert into public.accounts (id, owner_user_id) values ('${A}','${U_A}'),('${B}','${U_B}');
    insert into public.account_participants (account_id, class) values ('${A}','parent'),('${B}','parent');
    insert into public.communication_waivers (account_id, version, sha256) values ('${A}','v1',decode(repeat('00',32),'hex')),('${B}','v1',decode(repeat('00',32),'hex'));
    insert into public.listings (id, category, title, body, state_code, region, posted_by_account, posted_as)
      values ('${L}','materials','A listing','A body with enough text.','TX','Austin','${A}','parent');
  `);

  await t.test("the sender cannot choose the clock", () => {
    asUser(U_B, `insert into public.listing_replies (listing_id, from_account, body, created_at) values ('${L}','${B}','Hello there','2099-01-01');`);
    assert.equal(psql(`select created_at < now() + interval '1 minute' from public.listing_replies;`).trim(), "t");
  });

  await t.test("a replier who withdrew the waiver gets no further messages", () => {
    const thread = asUser(U_B, "select distinct thread_id from public.listing_replies_v;");
    psql(`update public.communication_waivers set withdrawn_at = now() where account_id='${B}';`);
    assert.match(failure(U_A, reply(L, A, "Still there?", thread)) ?? "", /not taking replies/);
  });

  await t.test("the author blocks from the author's own row in the thread", () => {
    psql(`update public.communication_waivers set withdrawn_at = null where account_id='${B}';`);
    const thread = asUser(U_B, "select distinct thread_id from public.listing_replies_v;");
    asUser(U_A, reply(L, A, "Yes it is", thread));
    const mine = asUser(U_A, "select id from public.listing_replies_v where mine limit 1;");
    asUser(U_A, `select public.block_reply_sender('${mine}');`);
    assert.equal(psql(`select count(*) from public.member_blocks;`).trim(), "1");
  });

  await t.test("replies are write-once for clients and a sender is rate limited", () => {
    assert.match(failure(U_B, "delete from public.listing_replies;") ?? "", /permission denied/);
    psql(`insert into public.member_blocks select null where false;`);
    psql(`delete from public.member_blocks;`);
    psql(`insert into public.listing_replies (listing_id, from_account, body, thread_id, thread_account) select '${L}','${B}','x', gen_random_uuid(), '${B}' from generate_series(1,60);`);
    assert.match(failure(U_B, reply(L, B, "one more")) ?? "", /too quickly/);
    assert.match(failure(U_A, `select public.reply_gate('${B}', '${L}', null);`) ?? "", /as yourself/);
  });

  await t.test("whitespace-only titles of any kind are refused", () => {
    assert.match(failure(U_A, `insert into public.listings (category, title, body, state_code, region, posted_by_account, posted_as) values ('materials', E'\\t\\n ', 'A body with enough text.', 'TX', 'Austin', '${A}', 'parent');`) ?? "", /title_(not_blank|visible)/);
  });
});

test("invisible-only text is blank, whatever the character", { skip: ready() ? false : "no local postgres; set TEST_DATABASE_URL" }, async () => {
  for (const ch of ["\u00A0", "\u200B", "\uFEFF", "\u2800", "\u180E", "\u0085", "\u00AD", "\u3164", "\uFFA0", "\uFE00", "\u061C"]) {
    const sql = `insert into public.listings (category, title, body, state_code, region, posted_by_account, posted_as) values ('materials', ${JSON.stringify(ch.repeat(3)).replace(/"/g, "'")}, 'A body with enough text.', 'TX', 'Austin', '${A}', 'parent');`;
    assert.match(failure(U_A, sql) ?? "", /title_(not_blank|visible)/, JSON.stringify(ch));
  }
  psql(`delete from public.listing_replies;`);
  assert.match(failure(U_B, reply(L, B, "\u00A0\u00A0\u00A0\u00A0\u00A0")) ?? "", /body_(not_blank|visible)/);
});

test("padding with invisible characters does not reach a minimum length", { skip: ready() ? false : "no local postgres; set TEST_DATABASE_URL" }, async () => {
  const ins = (title, body) => `insert into public.listings (category, title, body, state_code, region, posted_by_account, posted_as) values ('materials', '${title}', '${body}', 'TX', 'Austin', '${A}', 'parent');`;
  assert.match(failure(U_A, ins("a\u200B\u200B", "A body with enough text.")) ?? "", /title_visible/);
  assert.match(failure(U_A, ins("A title", "a\u200B\u200B\u200B\u200B\u200B\u200B\u200B\u200B\u200B")) ?? "", /body_visible/);
  assert.equal(failure(U_A, ins("A title \u200B ok", "A body with enough text.")), null);
  assert.equal(failure(U_A, ins("日本語の本", "これは十分な長さの本文です。")), null);
});
