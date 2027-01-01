import test from "node:test";
import assert from "node:assert/strict";
import { createServer } from "node:http";

import { dbHarness } from "./helpers.mjs";

/**
 * 12-month reply retention (0011_reply_retention.sql) against the real
 * migrations, and the scheduled route that runs it. Skips without
 * TEST_DATABASE_URL rather than pretend.
 */

const DB = "retention_test";

const SELLER = "cccccccc-0000-0000-0000-000000000001";
const BUYER = "cccccccc-0000-0000-0000-000000000002";
const USER_SELLER = "11111111-1111-1111-1111-11111111cccc";
const USER_BUYER = "22222222-2222-2222-2222-22222222cccc";

const { psql, asUser, failure, ready: probe, bootstrap } = dbHarness(DB);
const ready = probe();
const asService = (sql) => psql(`set role service_role;\n${sql}`).replace(/^SET\n/, "").trim();

test(
  "replies older than 12 months are purged unless both parties keep the thread",
  { skip: ready ? false : "no local postgres; set TEST_DATABASE_URL" },
  async (t) => {
    bootstrap();
    psql(
      `insert into auth.users (id, email) values
         ('${USER_SELLER}', 's@test.local'), ('${USER_BUYER}', 'b@test.local');
       insert into public.accounts (id, owner_user_id) values
         ('${SELLER}', '${USER_SELLER}'), ('${BUYER}', '${USER_BUYER}');
       insert into public.account_participants (account_id, class) values
         ('${SELLER}', 'parent'), ('${BUYER}', 'parent');`,
    );
    for (const user of [USER_SELLER, USER_BUYER]) {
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

    // One thread per listing, each with a buyer question and a seller answer.
    const thread = (title) => {
      const l = listing(title);
      asUser(
        USER_BUYER,
        `insert into public.listing_replies (listing_id, from_account, body)
         values ('${l}', public.current_account_id(), 'question ${title}');`,
      );
      const root = psql(`select id from public.listing_replies where body = 'question ${title}';`).trim();
      asUser(
        USER_SELLER,
        `insert into public.listing_replies (listing_id, from_account, body, thread_id)
         values ('${l}', public.current_account_id(), 'answer ${title}', '${root}');`,
      );
      return { l, root };
    };
    const age = (title, interval) =>
      psql(`update public.listing_replies set created_at = now() - interval '${interval}'
            where body in ('question ${title}', 'answer ${title}');`);
    const bodies = () =>
      psql(`select body from public.listing_replies order by body;`).trim().split("\n");

    const old = thread("old");
    const keptBoth = thread("keptboth");
    const keptOne = thread("keptone");
    const mixedRoot = () => psql(`select id from public.listing_replies where body = 'question mixed';`).trim();
    thread("recent");
    thread("mixed");
    age("old", "13 months");
    age("keptboth", "13 months");
    age("keptone", "13 months");
    age("recent", "11 months");
    // An old root with a reply from yesterday is a live conversation.
    psql(`update public.listing_replies set created_at = now() - interval '13 months' where body = 'question mixed';
          update public.listing_replies set created_at = now() - interval '1 day' where body = 'answer mixed';`);

    asUser(USER_BUYER, `select public.keep_my_thread('${keptBoth.root}');`);
    asUser(USER_SELLER, `select public.keep_my_thread('${keptBoth.root}');`);
    // Keeping twice is still one keep: the listing author never kept this thread.
    asUser(USER_BUYER, `select public.keep_my_thread('${keptOne.root}');`);
    asUser(USER_BUYER, `select public.keep_my_thread('${keptOne.root}');`);

    await t.test("only a party to a thread can keep it", () => {
      assert.match(failure(USER_BUYER, `select public.keep_my_thread('${crypto.randomUUID()}');`), /no such thread/);
      psql(`insert into auth.users (id, email) values ('33333333-3333-3333-3333-33333333cccc', 'x@test.local');
            insert into public.accounts (id, owner_user_id) values ('cccccccc-0000-0000-0000-000000000003', '33333333-3333-3333-3333-33333333cccc');`);
      assert.match(
        failure("33333333-3333-3333-3333-33333333cccc", `select public.keep_my_thread('${old.root}');`),
        /no such thread/,
      );
    });

    await t.test("non-service roles cannot purge or expire", () => {
      for (const fn of ["purge_expired_replies", "expire_listings"]) {
        assert.match(failure(USER_SELLER, `select public.${fn}();`), /permission denied/);
        assert.throws(() => psql(`set role anon; select public.${fn}();`), /permission denied/);
      }
      assert.equal(bodies().length, 10, "nothing may have been purged");
    });

    await t.test("old and one-sided threads go; both-kept, recent, and old-root-with-new-reply stay", () => {
      assert.equal(asService(`select public.purge_expired_replies();`), "4");
      assert.deepEqual(bodies(), [
        "answer keptboth",
        "answer mixed",
        "answer recent",
        "question keptboth",
        "question mixed",
        "question recent",
      ]);
      assert.equal(asService(`select public.purge_expired_replies();`), "0");
    });

    await t.test("a purged thread takes its one-sided keep with it", () => {
      assert.equal(psql(`select count(*) from public.reply_thread_keeps where thread_id = '${keptOne.root}';`).trim(), "0");
    });

    await t.test("un-keeping makes the thread purgeable", () => {
      asUser(USER_SELLER, `select public.keep_my_thread('${keptBoth.root}', false);`);
      assert.equal(asService(`select public.purge_expired_replies();`), "2");
      assert.equal(psql(`select count(*) from public.reply_thread_keeps;`).trim(), "0");
      assert.deepEqual(bodies(), ["answer mixed", "answer recent", "question mixed", "question recent"]);
    });

    await t.test("an account reads only its own keeps", () => {
      asUser(USER_BUYER, `select public.keep_my_thread('${mixedRoot()}');`);
      assert.equal(asUser(USER_BUYER, `select count(*) from public.reply_thread_keeps;`).trim(), "1");
      assert.equal(asUser(USER_SELLER, `select count(*) from public.reply_thread_keeps;`).trim(), "0");
      asUser(USER_BUYER, `select public.keep_my_thread('${mixedRoot()}', false);`);
    });

    await t.test("once the newest reply passes 12 months, the whole thread goes", () => {
      psql(`update public.listing_replies set created_at = now() - interval '12 months 1 day' where body = 'answer mixed';`);
      assert.equal(asService(`select public.purge_expired_replies();`), "2");
      assert.deepEqual(bodies(), ["answer recent", "question recent"]);
    });

    await t.test("expired listings change state, in the same job", () => {
      psql(`update public.listings set expires_at = now() - interval '1 day' where id = '${old.l}';`);
      assert.equal(asService(`select public.expire_listings();`), "1");
      assert.equal(psql(`select state from public.listings where id = '${old.l}';`).trim(), "expired");
      assert.equal(asService(`select public.expire_listings();`), "0");
    });
  },
);

test("the retention route refuses a bad secret and logs counts only", async (t) => {
  const calls = [];
  const stub = createServer((req, res) => {
    calls.push(req.url);
    res.setHeader("content-type", "application/json");
    res.end(req.url.endsWith("expire_listings") ? "3" : "7");
  });
  await new Promise((r) => stub.listen(0, "127.0.0.1", r));
  t.after(() => stub.close());

  process.env.NEXT_PUBLIC_SUPABASE_URL = `http://127.0.0.1:${stub.address().port}`;
  process.env.SUPABASE_SERVICE_ROLE_KEY = "test-service-key";
  process.env.JOBS_SECRET = "test-jobs-secret";
  const { POST } = await import("@/app/api/jobs/retention/route");
  const call = (secret) =>
    POST(new Request("http://localhost/api/jobs/retention", {
      method: "POST",
      headers: secret ? { "x-jobs-secret": secret } : {},
    }));

  const logged = [];
  const log = console.log;
  const err = console.error;
  console.log = console.error = (...args) => logged.push(args.join(" "));
  t.after(() => Object.assign(console, { log, error: err }));

  assert.equal((await call()).status, 401);
  assert.equal((await call("wrong-secret")).status, 401);
  assert.deepEqual(calls, [], "a refused call must not reach the database");

  const ok = await call("test-jobs-secret");
  assert.equal(ok.status, 200);
  assert.deepEqual(await ok.json(), { listingsExpired: 3, repliesPurged: 7 });
  assert.deepEqual(logged, ["retention job: 3 listings expired, 7 messages purged"]);
});

test("a failed purge step still logs the count from the step that succeeded", async (t) => {
  const stub = createServer((req, res) => {
    const expire = req.url.endsWith("expire_listings");
    res.statusCode = expire ? 200 : 500;
    res.setHeader("content-type", "application/json");
    res.end(expire ? "3" : JSON.stringify({ code: "XX000", message: "boom" }));
  });
  await new Promise((r) => stub.listen(0, "127.0.0.1", r));
  t.after(() => stub.close());

  process.env.NEXT_PUBLIC_SUPABASE_URL = `http://127.0.0.1:${stub.address().port}`;
  process.env.SUPABASE_SERVICE_ROLE_KEY = "test-service-key";
  process.env.JOBS_SECRET = "test-jobs-secret";
  const { POST } = await import("@/app/api/jobs/retention/route");

  const logged = [];
  const err = console.error;
  console.error = (...args) => logged.push(args.join(" "));
  t.after(() => Object.assign(console, { error: err }));

  const res = await POST(new Request("http://localhost/api/jobs/retention", {
    method: "POST",
    headers: { "x-jobs-secret": "test-jobs-secret" },
  }));
  assert.equal(res.status, 500);
  assert.deepEqual(logged, ["retention job failed: 3 listings expired, code XX000"]);
});
