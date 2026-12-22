import test from "node:test";
import assert from "node:assert/strict";
import { spawn } from "node:child_process";

import { dbHarness } from "./helpers.mjs";

const DB = "recipient_cap_test";
const { psql, failure, ready, bootstrap } = dbHarness(DB);

const AUTHOR_USER = "11111111-1111-1111-1111-111111111111";
const AUTHOR = "aaaaaaaa-0000-0000-0000-000000000001";
const LISTING = "bbbbbbbb-0000-0000-0000-000000000001";
const N = 12;
const user = (i) => `00000000-0000-0000-0000-${String(i).padStart(12, "0")}`;
const acct = (i) => `cccccccc-0000-0000-0000-${String(i).padStart(12, "0")}`;
const HASH = "d78753e725bf3e6e482dece488b3235088b68cb6ed9473c5eda74d041cc4254b";

/** One client insert on its own connection, so inserts really overlap. */
function insertAs(sub, account, body) {
  const sql = `set role authenticated; set request.jwt.claims = '${JSON.stringify({ sub, role: "authenticated" })}';
    insert into public.listing_replies (listing_id, from_account, body) values ('${LISTING}','${account}','${body}');`;
  return new Promise((resolve) => {
    const child = spawn("sudo", ["-u", "postgres", "psql", DB, "-v", "ON_ERROR_STOP=1", "-tA"]);
    let err = "";
    child.stderr.on("data", (d) => (err += d));
    child.on("close", (code) => resolve({ ok: code === 0, err }));
    child.stdin.end(sql);
  });
}

test("per-recipient cap: configurable, exact under concurrent inserts", { skip: ready() ? false : "no local postgres; set TEST_DATABASE_URL" }, async (t) => {
  bootstrap();
  const users = [...Array(N).keys()].map((i) => i + 1);
  psql(`
    insert into auth.users (id, email) values ('${AUTHOR_USER}','a@t'), ${users.map((i) => `('${user(i)}','u${i}@t')`).join(",")};
    insert into public.accounts (id, owner_user_id) values ('${AUTHOR}','${AUTHOR_USER}'), ${users.map((i) => `('${acct(i)}','${user(i)}')`).join(",")};
    insert into public.account_participants (account_id, class) values ('${AUTHOR}','parent'), ${users.map((i) => `('${acct(i)}','parent')`).join(",")};
    insert into public.communication_waivers (account_id, version, sha256)
      values ('${AUTHOR}','2026-10-09.1',decode('${HASH}','hex')), ${users.map((i) => `('${acct(i)}','2026-10-09.1',decode('${HASH}','hex'))`).join(",")};
    insert into public.listings (id, category, title, body, state_code, region, posted_by_account, posted_as)
      values ('${LISTING}','materials','A listing','A body with enough text.','TX','Austin','${AUTHOR}','parent');
  `);

  await t.test("the proposed thresholds are data, flagged as not approved", () => {
    assert.equal(psql("select value from public.app_limits where name='reply_recipient_per_hour';").trim(), "100");
    assert.match(psql("select note from public.app_limits where name='reply_recipient_per_hour';"), /PROPOSED, not approved/);
    assert.match(failure(AUTHOR_USER, "select * from public.app_limits;") ?? "", /permission denied/);
    assert.match(failure(AUTHOR_USER, "update public.app_limits set value = 1000000;") ?? "", /permission denied/);
  });

  await t.test("12 senders inserting at once land exactly the cap, no more", async () => {
    psql("update public.app_limits set value = 5 where name='reply_recipient_per_hour';");
    const results = await Promise.all(users.map((i) => insertAs(user(i), acct(i), `hello from ${i}`)));
    assert.equal(results.filter((r) => r.ok).length, 5, "exactly the cap succeeded");
    assert.equal(psql("select count(*) from public.listing_replies;").trim(), "5");
    for (const r of results.filter((r) => !r.ok)) assert.match(r.err, /receiving many messages/);
  });

  await t.test("raising the limit in data takes effect with no migration", async () => {
    psql("update public.app_limits set value = 8 where name='reply_recipient_per_hour';");
    const results = await Promise.all(users.map((i) => insertAs(user(i), acct(i), `again from ${i}`)));
    assert.equal(results.filter((r) => r.ok).length, 3, "5 existing + 3 more = 8");
    assert.equal(psql("select count(*) from public.listing_replies;").trim(), "8");
  });

  await t.test("the author's own answers are not counted against the author", async () => {
    const thread = psql("select thread_id from public.listing_replies limit 1;").trim();
    const r = await new Promise((resolve) => {
      const child = spawn("sudo", ["-u", "postgres", "psql", DB, "-v", "ON_ERROR_STOP=1", "-tA"]);
      let err = "";
      child.stderr.on("data", (d) => (err += d));
      child.on("close", (code) => resolve({ ok: code === 0, err }));
      child.stdin.end(`set role authenticated; set request.jwt.claims = '${JSON.stringify({ sub: AUTHOR_USER, role: "authenticated" })}';
        insert into public.listing_replies (listing_id, from_account, body, thread_id) values ('${LISTING}','${AUTHOR}','Thanks, yes','${thread}');`);
    });
    assert.ok(r.ok, r.err);
  });

  await t.test("the per-sender cap still holds, under concurrency, from the table", async () => {
    psql("delete from public.listing_replies; update public.app_limits set value = 1000 where name='reply_recipient_per_hour'; update public.app_limits set value = 4 where name='reply_sender_per_hour';");
    const results = await Promise.all([...Array(10)].map((_, k) => insertAs(user(1), acct(1), `burst ${k}`)));
    assert.equal(results.filter((r) => r.ok).length, 4);
    assert.equal(psql(`select count(*) from public.listing_replies where from_account='${acct(1)}';`).trim(), "4");
  });
});

test("crosswise replies between two accounts do not deadlock", { skip: ready() ? false : "no local postgres; set TEST_DATABASE_URL" }, async () => {
  // The author of one listing replies to the other's, and vice versa, together.
  psql(`delete from public.listing_replies; update public.app_limits set value = 100 where name='reply_recipient_per_hour'; update public.app_limits set value = 60 where name='reply_sender_per_hour';
    insert into public.listings (id, category, title, body, state_code, region, posted_by_account, posted_as)
      values ('bbbbbbbb-0000-0000-0000-000000000002','materials','Other listing','A body with enough text.','TX','Austin','${acct(1)}','parent');`);
  const to = (sub, account, listing, body) =>
    new Promise((resolve) => {
      const child = spawn("sudo", ["-u", "postgres", "psql", DB, "-v", "ON_ERROR_STOP=1", "-tA"]);
      let err = "";
      child.stderr.on("data", (d) => (err += d));
      child.on("close", (code) => resolve({ ok: code === 0, err }));
      child.stdin.end(`set role authenticated; set request.jwt.claims = '${JSON.stringify({ sub, role: "authenticated" })}';
        insert into public.listing_replies (listing_id, from_account, body) values ('${listing}','${account}','${body}');`);
    });
  for (let round = 0; round < 8; round++) {
    const results = await Promise.all([
      to(user(1), acct(1), LISTING, `x${round}`),
      to(AUTHOR_USER, AUTHOR, "bbbbbbbb-0000-0000-0000-000000000002", `y${round}`),
    ]);
    for (const r of results) assert.ok(r.ok, `round ${round}: ${r.err}`);
  }
});
