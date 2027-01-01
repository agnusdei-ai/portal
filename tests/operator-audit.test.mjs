import { readdirSync } from "node:fs";
import test from "node:test";
import assert from "node:assert/strict";

import { dbHarness, readStripped } from "./helpers.mjs";

/**
 * Operator read audit (0012_operator_audit.sql, amendment 1 section 4.5), run
 * against the real migrations. Skips without TEST_DATABASE_URL.
 */

const DB = "operator_audit_test";

const OP_ACCT = "cccccccc-0000-0000-0000-000000000001";
const SELLER = "cccccccc-0000-0000-0000-000000000002";
const BUYER = "cccccccc-0000-0000-0000-000000000003";
const OP = "11111111-1111-1111-1111-11111111cccc";
const USER_SELLER = "22222222-2222-2222-2222-22222222cccc";
const USER_BUYER = "33333333-3333-3333-3333-33333333cccc";

const { psql, asUser, ready: probe, bootstrap } = dbHarness(DB);
const ready = probe();

// asUser cannot set the session's assurance level, so this wears it explicitly.
const asLevel = (sub, aal, sql) =>
  psql(
    `set role authenticated; set request.jwt.claims = '${JSON.stringify({ sub, role: "authenticated", aal })}';\n${sql}`,
  );
const asService = (sql) => psql(`set role service_role;\n${sql}`);

const read = (id, ticket = "SUP-1042") => `select public.operator_read_reply('${id}', '${ticket}');`;
const auditRows = () => psql("select count(*) from public.operator_reads;").trim();

test(
  "an operator reads a reply only with the role, a second factor, and a ticket, and every read is logged",
  { skip: ready ? false : "no local postgres; set TEST_DATABASE_URL" },
  async (t) => {
    bootstrap();
    psql(
      `insert into auth.users (id, email) values
         ('${OP}', 'op@test.local'), ('${USER_SELLER}', 's@test.local'), ('${USER_BUYER}', 'b@test.local');
       insert into public.accounts (id, owner_user_id) values
         ('${OP_ACCT}', '${OP}'), ('${SELLER}', '${USER_SELLER}'), ('${BUYER}', '${USER_BUYER}');
       insert into public.account_participants (account_id, class) values
         ('${SELLER}', 'parent'), ('${BUYER}', 'parent');
       -- The primary key makes coop_listing_id not null, so an account-wide role needs a value.
       insert into public.user_roles (user_id, role, coop_listing_id)
         values ('${OP}', 'moderator', '00000000-0000-0000-0000-000000000000');
       insert into public.communication_waivers (account_id, version, sha256) values
         ('${SELLER}', 'test', decode('00', 'hex')), ('${BUYER}', 'test', decode('00', 'hex'));`,
    );
    const L = asUser(
      USER_SELLER,
      `insert into public.listings (category, title, body, state_code, region, posted_by_account, posted_as)
       values ('materials', 'Saxon Algebra kit', 'Third edition, solutions manual included.', 'TX', 'Austin', public.current_account_id(), 'parent')
       returning id;`,
    ).trim();
    asUser(
      USER_BUYER,
      `insert into public.listing_replies (listing_id, from_account, body)
       values ('${L}', public.current_account_id(), 'Is the kit still available?');`,
    );
    const R = psql(`select id from public.listing_replies;`).trim();

    await t.test("members cannot call it, and no audit row is written", () => {
      for (const user of [USER_SELLER, USER_BUYER]) {
        assert.throws(() => asLevel(user, "aal2", read(R)), /operator role required/);
      }
      assert.equal(auditRows(), "0");
    });

    await t.test("an operator without a second-factor session is refused", () => {
      assert.throws(() => asLevel(OP, "aal1", read(R)), /second-factor session/);
      assert.equal(auditRows(), "0");
    });

    await t.test("a missing or malformed ticket returns no body and writes no row", () => {
      for (const ticket of ["", "none", "sup-1042", "SUP-", "SUP-1; drop"]) {
        assert.throws(() => asLevel(OP, "aal2", read(R, ticket)), /operator_reads_ticket_check/);
      }
      assert.throws(() => asLevel(OP, "aal2", `select public.operator_read_reply('${R}', null);`));
      assert.equal(auditRows(), "0");
    });

    await t.test("an unknown reply returns nothing and writes no row", () => {
      assert.throws(() => asLevel(OP, "aal2", read(crypto.randomUUID())), /no such reply/);
      assert.equal(auditRows(), "0");
    });

    await t.test("a ticketed read returns the body and writes one audit row", () => {
      assert.match(asLevel(OP, "aal2", read(R)), /Is the kit still available\?/);
      assert.equal(
        psql(
          `select operator_account_id = '${OP_ACCT}' and ticket = 'SUP-1042'
             and target_type = 'reply' and target_id = '${R}' from public.operator_reads;`,
        ).trim(),
        "t",
      );
    });

    await t.test("only service_role reads the log; no client role can", () => {
      assert.equal(asService("select count(*) from public.operator_reads;").trim().split("\n").pop(), "1");
      for (const role of ["authenticated", "anon"]) {
        assert.throws(
          () => psql(`set role ${role}; select count(*) from public.operator_reads;`),
          /permission denied/,
        );
      }
      assert.throws(() => asLevel(OP, "aal2", "select count(*) from public.operator_reads;"), /permission denied/);
    });

    await t.test("no role can change or remove a row, owner included", () => {
      for (const sql of [
        "update public.operator_reads set ticket = 'SUP-9';",
        "delete from public.operator_reads;",
        "truncate public.operator_reads;",
      ]) {
        assert.throws(() => psql(sql), /append-only/);
        assert.throws(() => asService(sql), /permission denied/);
        assert.throws(() => asLevel(OP, "aal2", sql), /permission denied/);
      }
      assert.equal(auditRows(), "1");
    });

    await t.test("anon cannot call the function", () => {
      assert.throws(() => psql(`set role anon; ${read(R)}`), /permission denied/);
    });
  },
);

test("agent code never reaches the operator read", () => {
  for (const dir of ["src/lib/agents", "src/app/api/agents"]) {
    for (const file of readdirSync(dir, { recursive: true }).filter((f) => /\.tsx?$/.test(f))) {
      const text = readStripped(new URL(`../${dir}/${file}`, import.meta.url));
      assert.ok(!/operator/i.test(text), `${dir}/${file} must not touch the operator read`);
    }
  }
});
