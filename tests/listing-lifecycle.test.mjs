import test from "node:test";
import assert from "node:assert/strict";

import { dbHarness } from "./helpers.mjs";

const DB = "listing_lifecycle_test";
const { psql, asUser, failure, ready, bootstrap } = dbHarness(DB);

const U_A = "11111111-1111-1111-1111-111111111111";
const U_B = "22222222-2222-2222-2222-222222222222";
const U_MOD = "33333333-3333-3333-3333-333333333333";
const A = "aaaaaaaa-0000-0000-0000-000000000001";
const B = "aaaaaaaa-0000-0000-0000-000000000002";
const M = "aaaaaaaa-0000-0000-0000-000000000003";
const L = "bbbbbbbb-0000-0000-0000-000000000001";

const post = (id, title, extra = "") =>
  `insert into public.listings (id, category, title, body, state_code, region, posted_by_account, posted_as ${extra ? "," + extra.cols : ""})
   values ('${id}','materials','${title}','A body with enough text.','TX','Austin','${A}','parent' ${extra ? "," + extra.vals : ""});`;

test(
  "authors cannot revive, extend or reclassify listings; the database withdraws with the waiver and vouch",
  { skip: ready() ? false : "no local postgres; set TEST_DATABASE_URL" },
  async (t) => {
    bootstrap();
    psql(`
      insert into auth.users (id, email) values ('${U_A}','a@t.local'), ('${U_B}','b@t.local'), ('${U_MOD}','m@t.local');
      insert into public.accounts (id, owner_user_id) values ('${A}','${U_A}'), ('${B}','${U_B}'), ('${M}','${U_MOD}');
      insert into public.account_participants (account_id, class) values ('${A}','parent'), ('${A}','teacher'), ('${B}','parent'), ('${M}','parent');
      insert into public.communication_waivers (account_id, version, sha256) values ('${A}','v1','\\x00'), ('${B}','v1','\\x00'), ('${M}','v1','\\x00');
      insert into public.user_roles (user_id, role) values ('${U_MOD}','moderator');
    `);

    await t.test("a posted listing gets service-set lifetime, whatever the poster sends", () => {
      asUser(U_A, post(L, "First", { cols: "created_at, expires_at, state", vals: "'2000-01-01', now() + interval '100 years', 'removed'" }));
      assert.equal(psql(`select state, expires_at < now() + interval '31 days', created_at > now() - interval '1 day' from public.listings where id='${L}';`).trim(), "active|t|t");
    });

    await t.test("an author cannot extend expiry, change class, category or place", () => {
      for (const set of ["expires_at = now() + interval '10 years'", "posted_as = 'teacher'", "category = 'coop_opening'", "region = 'Elsewhere'", "created_at = '2000-01-01'"]) {
        assert.match(failure(U_A, `update public.listings set ${set} where id='${L}';`) ?? "", /cannot be changed/, set);
      }
    });

    await t.test("an author can withdraw but cannot undo a removal", () => {
      psql(`update public.listings set state='removed' where id='${L}';`);
      assert.match(failure(U_A, `update public.listings set state='active' where id='${L}';`) ?? "", /nothing else/);
      assert.match(failure(U_A, `update public.listings set state='withdrawn' where id='${L}';`) ?? "", /nothing else/);
    });

    await t.test("a moderator can remove a listing", () => {
      psql(`update public.listings set state='active' where id='${L}';`);
      assert.equal(failure(U_MOD, `update public.listings set state='removed' where id='${L}';`), null);
    });

    await t.test("an unfiltered withdrawal by a moderator cannot be used to withdraw others' own-account scope: the database handles it per account", () => {
      psql(`update public.listings set state='active' where id='${L}';`);
      asUser(U_B, `insert into public.listings (category, title, body, state_code, region, posted_by_account, posted_as) values ('materials','B listing','A body with enough text.','TX','Austin','${B}','parent');`);
      psql(`update public.communication_waivers set withdrawn_at = now() where account_id = '${B}';`);
      assert.equal(psql(`select title, state from public.listings where posted_by_account='${B}';`).trim(), "B listing|withdrawn");
      assert.equal(psql(`select state from public.listings where id='${L}';`).trim(), "active");
    });

    await t.test("replies are refused on closed listings with the same message as a block", () => {
      psql(`update public.listings set state='withdrawn' where id='${L}';`);
      assert.match(failure(U_MOD, `insert into public.listing_replies (listing_id, from_account, body) values ('${L}','${M}','hi');`) ?? "", /not taking replies/);
      psql(`update public.listings set state='active' where id='${L}';`);
    });

    await t.test("revoking the last vouch withdraws that class's listings", () => {
      const COOP = "cccccccc-0000-0000-0000-000000000001";
      psql(`
        insert into public.coop_listings (id, slug, name, state_code, region, enquiry_ref) values ('${COOP}','c1','Co-op One','TX','Austin','ref-1');
        insert into public.coop_affiliations (account_id, coop_listing_id, class) values ('${A}','${COOP}','teacher');
        insert into public.listings (id, category, title, body, state_code, region, posted_by_account, posted_as)
          values ('bbbbbbbb-0000-0000-0000-000000000009','class_offering','Latin class','A body with enough text.','TX','Austin','${A}','teacher');
      `);
      psql(`update public.coop_affiliations set revoked_at = now() where account_id='${A}';`);
      assert.equal(psql(`select state from public.listings where title='Latin class';`).trim(), "withdrawn");
      assert.equal(psql(`select state from public.listings where id='${L}';`).trim(), "active");
    });

    await t.test("an overlong region is refused", () => {
      assert.match(failure(U_A, post("bbbbbbbb-0000-0000-0000-0000000000aa", "Long region").replace("'Austin'", `'${"x".repeat(81)}'`)) ?? "", /region_length|violates check/);
    });
  },
);

test(
  "reports only reach visible listings, say the same for missing ones, and are not duplicated",
  { skip: ready() ? false : "no local postgres; set TEST_DATABASE_URL" },
  () => {
    const db = dbHarness("report_target_test");
    db.bootstrap();
    db.psql(`
      insert into auth.users (id, email) values ('${U_A}','a@t.local'), ('${U_B}','b@t.local');
      insert into public.accounts (id, owner_user_id) values ('${A}','${U_A}'), ('${B}','${U_B}');
      insert into public.account_participants (account_id, class) values ('${A}','parent'), ('${B}','parent');
      insert into public.communication_waivers (account_id, version, sha256) values ('${A}','v1','\\x00'), ('${B}','v1','\\x00');
      insert into public.listings (id, category, title, body, state_code, region, posted_by_account, posted_as)
        values ('${L}','materials','Reportable','A body with enough text.','TX','Austin','${A}','parent');
    `);
    const report = (id) => `insert into public.listing_reports (listing_id, reported_by, reason) values ('${id}','${B}','spam or worse');`;
    assert.equal(db.failure(U_B, report(L)), null);
    assert.match(db.failure(U_B, report(L)) ?? "", /duplicate key|one_per_reporter/);
    const missing = db.failure(U_B, report("bbbbbbbb-0000-0000-0000-0000000000ee")) ?? "";
    db.psql(`update public.listings set state = 'removed' where id = '${L}';`);
    db.psql(`update public.listing_reports set resolved_at = now();`);
    const hidden = db.failure(U_B, report(L)) ?? "";
    assert.match(missing, /not available/);
    assert.match(hidden, /not available/);
  },
);

test(
  "a closed listing can be reported by an account that replied on it, and by no one else",
  { skip: ready() ? false : "no local postgres; set TEST_DATABASE_URL" },
  () => {
    const db = dbHarness("report_closed_test");
    db.bootstrap();
    const U_C = "44444444-4444-4444-4444-444444444444";
    const C = "aaaaaaaa-0000-0000-0000-000000000004";
    db.psql(`
      insert into auth.users (id, email) values ('${U_A}','a@t.local'), ('${U_B}','b@t.local'), ('${U_C}','c@t.local');
      insert into public.accounts (id, owner_user_id) values ('${A}','${U_A}'), ('${B}','${U_B}'), ('${C}','${U_C}');
      insert into public.account_participants (account_id, class) values ('${A}','parent'), ('${B}','parent'), ('${C}','parent');
      insert into public.communication_waivers (account_id, version, sha256)
        values ('${A}','2026-10-09.1',decode('d78753e725bf3e6e482dece488b3235088b68cb6ed9473c5eda74d041cc4254b','hex')),
               ('${B}','2026-10-09.1',decode('d78753e725bf3e6e482dece488b3235088b68cb6ed9473c5eda74d041cc4254b','hex')),
               ('${C}','2026-10-09.1',decode('d78753e725bf3e6e482dece488b3235088b68cb6ed9473c5eda74d041cc4254b','hex'));
      insert into public.listings (id, category, title, body, state_code, region, posted_by_account, posted_as)
        values ('${L}','materials','Scam listing','A body with enough text.','TX','Austin','${A}','parent');
    `);
    db.asUser(U_B, `insert into public.listing_replies (listing_id, from_account, body) values ('${L}','${B}','Interested, how do I pay?');`);
    db.psql(`update public.listings set state = 'withdrawn' where id = '${L}';`); // the scam withdraws
    const report = (who, id) => `insert into public.listing_reports (listing_id, reported_by, reason) values ('${id}','${who}','took my deposit');`;
    assert.equal(db.failure(U_B, report(B, L)), null, "the replier can still report it");
    assert.match(db.failure(U_C, report(C, L)) ?? "", /not available/, "a stranger cannot tell it exists");
    assert.match(db.failure(U_C, report(C, "bbbbbbbb-0000-0000-0000-0000000000ee")) ?? "", /not available/);
    // No time limit: the same holds for an expired listing.
    db.psql(`update public.listing_reports set resolved_at = now(); update public.listings set state='active', expires_at = now() - interval '400 days' where id='${L}';`);
    assert.equal(db.failure(U_B, report(B, L)), null);
  },
);
