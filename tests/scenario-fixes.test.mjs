import test from "node:test";
import assert from "node:assert/strict";
import { dbHarness } from "./helpers.mjs";

const { psql, failure, ready, bootstrap } = dbHarness("scenario_fixes_test");
const ownerFail = (sql) => {
  try {
    psql(sql);
    return null;
  } catch (err) {
    return String(err.stderr ?? err.message);
  }
};
const U_A = "11111111-1111-1111-1111-111111111111";
const U_B = "22222222-2222-2222-2222-222222222222";
const U_MOD = "33333333-3333-3333-3333-333333333333";
const U_DIR = "44444444-4444-4444-4444-444444444444";
const A = "aaaaaaaa-0000-0000-0000-000000000001";
const B = "aaaaaaaa-0000-0000-0000-000000000002";
const M = "aaaaaaaa-0000-0000-0000-000000000003";
const D = "aaaaaaaa-0000-0000-0000-000000000004";
const L = "bbbbbbbb-0000-0000-0000-000000000001";
const C = "cccccccc-0000-0000-0000-000000000001";

test("round-1 scenario fixes hold", { skip: ready() ? false : "no local postgres; set TEST_DATABASE_URL" }, async (t) => {
  bootstrap();
  psql(`
    insert into auth.users (id, email) values ('${U_A}','a@t'),('${U_B}','b@t'),('${U_MOD}','m@t'),('${U_DIR}','d@t');
    insert into public.accounts (id, owner_user_id) values ('${A}','${U_A}'),('${B}','${U_B}'),('${M}','${U_MOD}'),('${D}','${U_DIR}');
    insert into public.account_participants (account_id, class) values ('${A}','parent'),('${B}','parent'),('${M}','parent'),('${D}','parent');
    insert into public.communication_waivers (account_id, version, sha256) values ('${A}','v1','\\x00'),('${B}','v1','\\x00'),('${M}','v1','\\x00');
    insert into public.coop_listings (id, slug, name, enquiry_ref) values ('${C}','c1','Co-op','ref-1');
    insert into public.user_roles (user_id, role) values ('${U_MOD}','moderator');
    insert into public.user_roles (user_id, role, coop_listing_id) values ('${U_DIR}','coop_director','${C}');
    insert into public.listings (id, category, title, body, state_code, region, posted_by_account, posted_as)
      values ('${L}','materials','First one','A body with enough text.','TX','Austin','${A}','parent');
  `);

  await t.test("a director edits the co-op but not its identity, and can unlist it", () => {
    assert.match(failure(U_DIR, `update public.coop_listings set slug='x' where id='${C}';`) ?? "", /cannot be changed/);
    assert.match(failure(U_DIR, `update public.coop_listings set enquiry_ref='x' where id='${C}';`) ?? "", /cannot be changed/);
    assert.equal(failure(U_DIR, `update public.coop_listings set name='Renamed', is_listed=false where id='${C}';`), null);
    assert.equal(psql(`select name, is_listed from public.coop_listings where id='${C}';`).trim(), "Renamed|f");
    assert.equal(psql(`set role authenticated; select count(*) from public.coop_listings;`).trim().split("\n").pop(), "0");
  });

  await t.test("a waiver is withdrawn or re-accepted, never edited", () => {
    assert.equal(failure(U_B, `update public.communication_waivers set version='v9', sha256='\\x01', accepted_at='2000-01-01' where account_id='${B}';`), null);
    assert.equal(psql(`select version, accepted_at > now() - interval '1 day' from public.communication_waivers where account_id='${B}';`).trim(), "v1|t");
    assert.equal(failure(U_B, `update public.communication_waivers set withdrawn_at='2000-01-01' where account_id='${B}';`), null);
    assert.equal(psql(`select withdrawn_at > now() - interval '1 day' from public.communication_waivers where account_id='${B}';`).trim(), "t");
    assert.equal(failure(U_B, `update public.communication_waivers set withdrawn_at=null, version='2026-10-09.1', sha256=decode('d78753e725bf3e6e482dece488b3235088b68cb6ed9473c5eda74d041cc4254b','hex') where account_id='${B}';`), null);
    assert.equal(psql(`select withdrawn_at is null from public.communication_waivers where account_id='${B}';`).trim(), "t");
  });

  await t.test("moderators change state only; closed listings are not edited", () => {
    assert.match(failure(U_MOD, `update public.listings set expires_at = now() + interval '10 years' where id='${L}';`) ?? "", /cannot be changed/);
    assert.match(failure(U_MOD, `update public.listings set posted_by_account='${M}' where id='${L}';`) ?? "", /cannot be changed/);
    psql(`update public.listings set state='removed' where id='${L}';`);
    assert.match(failure(U_A, `update public.listings set title='Edited title' where id='${L}';`) ?? "", /closed listing/);
    psql(`update public.listings set state='active' where id='${L}';`);
    assert.equal(failure(U_A, `update public.listings set title='Edited title' where id='${L}';`), null);
  });

  await t.test("a report must name its reporter; a resolved report stays resolved", () => {
    assert.match(failure(U_B, `insert into public.listing_reports (listing_id, reported_by, reason) values ('${L}', null, 'spam spam spam');`) ?? "", /row-level security/);
    assert.equal(failure(U_B, `insert into public.listing_reports (listing_id, reported_by, reason) values ('${L}','${B}','spam spam spam');`), null);
    psql(`update public.listing_reports set resolved_at=now(), resolved_by='${U_MOD}', resolution='listing_removed';`);
    assert.match(ownerFail(`update public.listing_reports set resolved_at=now(), resolution='dismissed';`) ?? "", /already resolved/);
  });

  await t.test("a reply to a missing listing reads like a closed one", () => {
    const err = failure(U_B, `insert into public.listing_replies (listing_id, from_account, body) values ('bbbbbbbb-9999-0000-0000-000000000009','${B}','Hello there friend');`);
    assert.match(err ?? "", /not taking replies/);
  });

  await t.test("the public roles cannot truncate", () => {
    for (const role of ["anon", "authenticated"]) {
      assert.match(ownerFail(`set role ${role}; truncate public.abuse_events;`) ?? "", /permission denied/, role);
    }
  });
});
