import test from "node:test";
import assert from "node:assert/strict";

import { dbHarness } from "./helpers.mjs";

// Moderation runs on the moderator's own session: a current moderator role AND aal2,
// enforced in the database so no page or server action is the only gate.
const DB = "moderation_access_test";
const MEMBER = "11111111-1111-1111-1111-111111111111";
const REPORTER = "22222222-2222-2222-2222-222222222222";
const MOD = "33333333-3333-3333-3333-333333333333";
const REVOKED = "44444444-4444-4444-4444-444444444444";
const MOD2 = "55555555-5555-5555-5555-555555555555";
const COOP_MOD = "66666666-6666-6666-6666-666666666666";
const COOP = "cccccccc-0000-0000-0000-000000000001";
const A = "aaaaaaaa-0000-0000-0000-000000000001";
const B = "aaaaaaaa-0000-0000-0000-000000000002";
const MEMBER2 = REPORTER;
const LISTING = "dddddddd-0000-0000-0000-000000000001";
const REPORT = "eeeeeeee-0000-0000-0000-000000000001";
const { psql, admin, ready, bootstrap } = dbHarness(DB);

const run = (role, claims, sql) =>
  psql(`set role ${role}; set request.jwt.claims = '${JSON.stringify(claims)}';\n${sql}`)
    .split("\n").filter((l) => l !== "SET" && !/^(INSERT|UPDATE|DELETE) \d+/.test(l)).join("\n").trim();
const as = (sub, aal, sql) => run("authenticated", { sub, role: "authenticated", aal }, sql);
const anon = (sql) => run("anon", { role: "anon" }, sql);
const refused = (fn) => {
  try {
    fn();
    return null;
  } catch (err) {
    return String(err.stderr ?? err.message);
  }
};

const READS = [
  ["listing_reports", "select count(*) from public.listing_reports;"],
  ["abuse_events", "select count(*) from public.abuse_events;"],
  ["payment_disputes", "select count(*) from public.payment_disputes;"],
  ["operator_reads", "select count(*) from public.operator_reads;"],
  ["moderation_actions", "select count(*) from public.moderation_actions;"],
];

test(
  "moderation needs a current moderator in an aal2 session, in reads and in actions",
  { skip: ready() ? false : "no local postgres; set TEST_DATABASE_URL" },
  async (t) => {
    bootstrap();
    t.after(() => admin(`drop database if exists ${DB} with (force)`));
    psql(`
      insert into auth.users (id, email) values ('${MEMBER}', 'a@test.local'), ('${REPORTER}', 'b@test.local'), ('${MOD}', 'm@test.local'), ('${REVOKED}', 'r@test.local'), ('${MOD2}', 'm2@test.local'), ('${COOP_MOD}', 'c@test.local');
      insert into public.coop_listings (id, slug, name, enquiry_ref) values ('${COOP}', 'test-coop', 'Test co-op', 'ref');
      insert into public.accounts (id, owner_user_id) values ('${A}', '${MEMBER}'), ('${B}', '${REPORTER}');
      insert into public.account_participants (account_id, class) values ('${A}', 'parent'), ('${B}', 'parent');
      insert into public.communication_waivers (account_id, version, sha256) values ('${A}', 't', '\\x00'), ('${B}', 't', '\\x00');
      insert into public.user_roles (user_id, role) values ('${MOD}', 'moderator'), ('${REVOKED}', 'moderator'), ('${MOD2}', 'moderator');
      insert into public.user_roles (user_id, role, coop_listing_id) values ('${COOP_MOD}', 'moderator', '${COOP}');
      insert into public.listings (id, category, title, body, state_code, region, posted_by_account, posted_as) values
        ('${LISTING}', 'materials', 'Kit', 'Synthetic body.', 'TX', 'Austin', '${A}', 'parent');
      insert into public.listing_reports (id, listing_id, reason, reported_by) values ('${REPORT}', '${LISTING}', 'test', '${B}');
      insert into public.abuse_events (account_id, kind, action) values ('${A}', 'rate_limit', 'blocked');
      insert into public.payment_disputes (processor_reference, kind) values ('synthetic-ref', 'dispute');
      insert into public.operator_reads (operator_user_id, listing_id, reason) values ('${MOD}', '${LISTING}', 'report');
      delete from public.user_roles where user_id = '${REVOKED}';`);

    // The denied actors: anonymous, a member at each level, a moderator at aal1, and a revoked moderator.
    const denied = [
      ["anonymous", (sql) => anon(sql)],
      ["member aal1", (sql) => as(MEMBER, "aal1", sql)],
      ["member aal2", (sql) => as(MEMBER, "aal2", sql)],
      ["moderator aal1", (sql) => as(MOD, "aal1", sql)],
      ["revoked moderator aal2", (sql) => as(REVOKED, "aal2", sql)],
      ["co-op-scoped moderator aal2", (sql) => as(COOP_MOD, "aal2", sql)],
    ];

    for (const [who, run_] of denied) {
      await t.test(`${who} reads nothing sensitive`, () => {
        for (const [table, sql] of READS) {
          // Either the privilege is missing or RLS returns no rows; never a row.
          const err = refused(() => assert.equal(run_(sql), "0"));
          assert.ok(err === null || /permission denied/.test(err), `${who} read ${table}: ${err}`);
        }
      });
      await t.test(`${who} cannot moderate`, () => {
        assert.match(refused(() => run_(`select public.moderate_listing('${LISTING}', 'removed');`)) ?? "", /multi-factor|permission denied/);
        assert.match(refused(() => run_(`select public.resolve_report('${REPORT}');`)) ?? "", /multi-factor|permission denied/);
      });
    }

    await t.test("a moderator's session cannot write moderation tables or listings directly", () => {
      assert.match(refused(() => as(MOD, "aal2", `update public.listing_reports set resolved_at = now();`)) ?? "", /permission denied/);
      assert.match(refused(() => as(MOD, "aal2", `insert into public.moderation_actions (moderator_user_id, listing_id, action) values ('${MOD}', '${LISTING}', 'remove');`)) ?? "", /permission denied/);
      // RLS leaves no policy that lets a moderator update someone else's listing.
      assert.equal(as(MOD, "aal2", `with u as (update public.listings set state = 'removed' where id = '${LISTING}' returning 1) select count(*) from u;`), "0");
      assert.equal(admin_state(), "active");
    });

    await t.test("a moderator at aal2 reads reports, moderates, and is recorded from their identity", () => {
      assert.equal(as(MOD, "aal2", `select count(*) from public.listing_reports;`), "1");
      assert.equal(as(MOD, "aal2", `select count(*) from public.abuse_events;`), "1");
      assert.equal(as(MOD, "aal2", `select count(*) from public.payment_disputes;`), "1");
      assert.equal(as(MOD, "aal2", `select count(*) from public.operator_reads;`), "1");
      as(MOD, "aal2", `select public.moderate_listing('${LISTING}', 'removed');`);
      assert.equal(admin_state(), "removed");
      as(MOD, "aal2", `select public.resolve_report('${REPORT}');`);
      assert.equal(psql(`select count(*) from public.listing_reports where id = '${REPORT}' and resolved_at is not null;`).trim(), "1");
      assert.equal(
        as(MOD, "aal2", `select moderator_user_id || ':' || action from public.moderation_actions order by created_at, action;`).split("\n").sort().join(","),
        `${MOD}:remove,${MOD}:resolve_report`,
      );
      assert.match(refused(() => as(MOD, "aal2", `select public.resolve_report('${REPORT}');`)) ?? "", /no open report/);
      // A removed listing is visible to a moderator at aal2 only.
      assert.equal(as(MOD, "aal2", `select count(*) from public.listings where id = '${LISTING}';`), "1");
      assert.equal(as(MOD, "aal1", `select count(*) from public.listings where id = '${LISTING}';`), "0");
      assert.equal(as(MEMBER2, "aal2", `select count(*) from public.listings where id = '${LISTING}';`), "0");
    });

    await t.test("a moderator who authors the listing cannot restore or remove it by direct update", () => {
      // Every removal and restore goes through moderate_listing so it is logged.
      psql(`insert into public.user_roles (user_id, role) values ('${MEMBER}', 'moderator');`);
      assert.match(refused(() => as(MEMBER, "aal2", `update public.listings set state = 'active' where id = '${LISTING}';`)) ?? "", /only moderate_listing changes/);
      psql(`update public.listings set state = 'active' where id = '${LISTING}';`);
      assert.match(refused(() => as(MEMBER, "aal2", `update public.listings set state = 'removed' where id = '${LISTING}';`)) ?? "", /only moderate_listing changes/);
      psql(`delete from public.user_roles where user_id = '${MEMBER}'; update public.listings set state = 'removed' where id = '${LISTING}';`);
    });

    await t.test("a listing's author cannot undo a removal, and only a removed listing is restored", () => {
      assert.match(refused(() => as(MEMBER, "aal1", `update public.listings set state = 'active' where id = '${LISTING}';`)) ?? "", /only moderate_listing changes/);
      assert.equal(admin_state(), "removed");
      assert.match(refused(() => as(MOD, "aal2", `select public.moderate_listing('${LISTING}', 'removed');`)) ?? "", /nothing to change/);
      as(MOD2, "aal2", `select public.moderate_listing('${LISTING}', 'active');`);
      assert.equal(admin_state(), "active");
      // Not removed, so there is nothing to restore; a withdrawn listing stays withdrawn.
      psql(`update public.listings set state = 'withdrawn' where id = '${LISTING}';`);
      assert.match(refused(() => as(MOD, "aal2", `select public.moderate_listing('${LISTING}', 'active');`)) ?? "", /nothing to change/);
      psql(`update public.listings set state = 'active' where id = '${LISTING}';`);
    });

    await t.test("each action names the moderator who made it", () => {
      assert.equal(
        psql(`select string_agg(moderator_user_id || ':' || action, ',' order by action, moderator_user_id) from public.moderation_actions;`).trim(),
        `${MOD}:remove,${MOD}:resolve_report,${MOD2}:restore`,
      );
    });

    await t.test("a moderator cannot set a state other than remove or restore", () => {
      assert.match(refused(() => as(MOD, "aal2", `select public.moderate_listing('${LISTING}', 'expired');`)) ?? "", /removes or restores/);
    });

    await t.test("anonymous holds no privilege on any moderation table", () => {
      for (const table of ["listing_reports", "abuse_events", "payment_disputes", "operator_reads", "moderation_actions"]) {
        assert.equal(
          psql(`select has_table_privilege('anon', 'public.${table}', 'select,insert,update,delete,truncate,references,trigger');`).trim(),
          "f",
          `anon has a privilege on ${table}`,
        );
      }
    });

    await t.test("after actions exist, no denied actor can read the action log", () => {
      for (const [who, run_] of denied) {
        const err = refused(() => assert.equal(run_("select count(*) from public.moderation_actions;"), "0"));
        assert.ok(err === null || /permission denied/.test(err), `${who}: ${err}`);
      }
    });

    await t.test("a reporter cannot file a report that is already resolved", () => {
      assert.match(
        refused(() => as(REPORTER, "aal1", `insert into public.listing_reports (listing_id, reason, reported_by, resolved_at) values ('${LISTING}', 'hidden', '${B}', now());`)) ?? "",
        /row-level security/,
      );
    });

    await t.test("ordinary members still file reports and cannot read them back", () => {
      as(REPORTER, "aal1", `insert into public.listing_reports (listing_id, reason, reported_by) values ('${LISTING}', 'again', '${B}');`);
      assert.equal(as(REPORTER, "aal1", `select count(*) from public.listing_reports;`), "0");
    });

    await t.test("the trail survives deleting the listing", () => {
      psql(`delete from public.listings where id = '${LISTING}';`);
      assert.equal(psql(`select count(*) from public.moderation_actions;`).trim(), "3");
    });

    function admin_state() {
      return psql(`select state from public.listings where id = '${LISTING}';`).trim();
    }
  },
);
