import test from "node:test";
import assert from "node:assert/strict";

import { dbHarness } from "./helpers.mjs";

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
         ('${SELLER}', 'test', decode('00', 'hex')), ('${BUYER}', 'test', decode('00', 'hex')),
         ('${OP_ACCT}', 'test', decode('00', 'hex'));
       insert into public.account_participants (account_id, class) values ('${OP_ACCT}', 'parent');`,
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
    psql(`insert into public.operator_tickets (ref, opened_by, reply_id) values ('SUP-1042', '${OP_ACCT}', '${R}');`);

    // A reported listing with a reply, one the operator wrote, and one on the operator's listing.
    const newListing = (user, title) =>
      asUser(
        user,
        `insert into public.listings (category, title, body, state_code, region, posted_by_account, posted_as)
         values ('materials', '${title}', 'Synthetic body.', 'TX', 'Austin', public.current_account_id(), 'parent')
         returning id;`,
      ).trim();
    const reply = (user, listing, body) =>
      asUser(
        user,
        `insert into public.listing_replies (listing_id, from_account, body)
         values ('${listing}', public.current_account_id(), '${body}') returning id;`,
      ).trim();
    const L2 = newListing(USER_SELLER, "Reported kit");
    const R2 = reply(USER_BUYER, L2, "Reported thread body.");
    const reportReply = (reply, by = BUYER) =>
      psql(`insert into public.listing_reports (listing_id, reply_id, on_reply, reported_by, reason)
            select listing_id, id, true, '${by}', 'spam' from public.listing_replies where id = '${reply}';`);
    reportReply(R2);
    const OWN_L = newListing(USER_SELLER, "Other kit");
    const OWN_R = reply(USER_BUYER, OWN_L, "Unreported thread body.");
    const OP_R = reply(OP, OWN_L, "Operator wrote this.");
    const OP_L = newListing(OP, "Operator kit");
    const OP_LR = reply(USER_BUYER, OP_L, "Reply to the operator.");
    for (const r of [OWN_R, OP_R, OP_LR]) reportReply(r);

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
        assert.throws(() => asLevel(OP, "aal2", read(R2, ticket)), /operator_reads_ticket_check/);
      }
      assert.throws(() => asLevel(OP, "aal2", `select public.operator_read_reply('${R2}', null);`));
      assert.equal(auditRows(), "0");
    });

    await t.test("an unreported reply needs a registered ticket, whatever its format", () => {
      assert.throws(() => asLevel(OP, "aal2", read(R, "AAA-1")), /no open report or registered ticket/);
      assert.equal(auditRows(), "0");
    });

    await t.test("an operator cannot read their own replies or replies on their own listings", () => {
      for (const id of [OP_R, OP_LR]) {
        assert.throws(() => asLevel(OP, "aal2", read(id)), /no such reply/);
      }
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

    await t.test("a reported reply is readable with any well-formed ticket", () => {
      assert.match(asLevel(OP, "aal2", read(R2, "AAA-1")), /Reported thread body\./);
      assert.equal(auditRows(), "2");
    });

    await t.test("service_role cannot read reply bodies directly, so the audited function is the only path", () => {
      assert.throws(() => asService("select body from public.listing_replies;"), /permission denied/);
    });

    await t.test("only service_role touches tickets", () => {
      asService("insert into public.operator_tickets (ref, opened_by, reply_id) values ('SUP-2', gen_random_uuid(), gen_random_uuid());");
      for (const role of ["authenticated", "anon"]) {
        assert.throws(() => psql(`set role ${role}; select count(*) from public.operator_tickets;`), /permission denied/);
      }
      assert.throws(
        () => asLevel(OP, "aal2", "insert into public.operator_tickets (ref, opened_by, reply_id) values ('SUP-3', gen_random_uuid(), gen_random_uuid());"),
        /permission denied/,
      );
    });

    await t.test("only service_role reads the log; no client role can", () => {
      assert.equal(asService("select count(*) from public.operator_reads;").trim().split("\n").pop(), "2");
      for (const role of ["authenticated", "anon"]) {
        assert.throws(
          () => psql(`set role ${role}; select count(*) from public.operator_reads;`),
          /permission denied/,
        );
      }
      assert.throws(() => asLevel(OP, "aal2", "select count(*) from public.operator_reads;"), /permission denied/);
    });

    await t.test("no role holds a change grant, and the triggers block the owner's update, delete and truncate", () => {
      for (const sql of [
        "update public.operator_reads set ticket = 'SUP-9';",
        "delete from public.operator_reads;",
        "truncate public.operator_reads;",
      ]) {
        assert.throws(() => psql(sql), /append-only/);
        assert.throws(() => asService(sql), /permission denied/);
        assert.throws(() => asLevel(OP, "aal2", sql), /permission denied/);
      }
      assert.equal(auditRows(), "2");
    });

    await t.test("anon cannot call the function", () => {
      assert.throws(() => psql(`set role anon; ${read(R)}`), /permission denied/);
    });

    await t.test("a ticket covers only the reply it names, and the operator's own report opens nothing", () => {
      const R3 = reply(USER_BUYER, L, "A second unreported reply.");
      assert.throws(() => asLevel(OP, "aal2", read(R3, "SUP-1042")), /no open report or registered ticket/);
      reportReply(R3, OP_ACCT);
      assert.throws(() => asLevel(OP, "aal2", read(R3, "SUP-1042")), /no open report or registered ticket/);
      psql(`update public.listing_reports set resolved_at = now() where reply_id = '${R2}';`);
      assert.throws(() => asLevel(OP, "aal2", read(R2, "SUP-1042")), /no open report or registered ticket/);
    });
  },
);
