import test from "node:test";
import assert from "node:assert/strict";
import { dbHarness } from "./helpers.mjs";

const { psql, failure, ready, bootstrap } = dbHarness("round2_fixes_test");
const U_A = "11111111-1111-1111-1111-111111111111";
const U_B = "22222222-2222-2222-2222-222222222222";
const U_MOD = "33333333-3333-3333-3333-333333333333";
const U_DIR = "44444444-4444-4444-4444-444444444444";
const A = "aaaaaaaa-0000-0000-0000-000000000001";
const B = "aaaaaaaa-0000-0000-0000-000000000002";
const M = "aaaaaaaa-0000-0000-0000-000000000003";
const D = "aaaaaaaa-0000-0000-0000-000000000004";
const C = "cccccccc-0000-0000-0000-000000000001";
const L = "bbbbbbbb-0000-0000-0000-000000000001";
const LM = "bbbbbbbb-0000-0000-0000-000000000002";
const SHA = "\\x" + "00".repeat(32);

test("round-2 fixes hold", { skip: ready() ? false : "no local postgres; set TEST_DATABASE_URL" }, async (t) => {
  bootstrap();
  psql(`
    insert into auth.users (id, email) values ('${U_A}','a@t'),('${U_B}','b@t'),('${U_MOD}','m@t'),('${U_DIR}','d@t');
    insert into public.accounts (id, owner_user_id) values ('${A}','${U_A}'),('${B}','${U_B}'),('${M}','${U_MOD}'),('${D}','${U_DIR}');
    insert into public.account_participants (account_id, class) values ('${A}','parent'),('${A}','teacher'),('${B}','parent'),('${M}','parent'),('${D}','parent');
    insert into public.communication_waivers (account_id, version, sha256) values ('${A}','v1','${SHA}'),('${M}','v1','${SHA}');
    insert into public.coop_listings (id, slug, name, enquiry_ref) values ('${C}','c1','Co-op','ref-1');
    insert into public.coop_affiliations (coop_listing_id, account_id, class) values ('${C}','${A}','teacher');
    insert into public.user_roles (user_id, role) values ('${U_MOD}','moderator');
    insert into public.user_roles (user_id, role, coop_listing_id) values ('${U_DIR}','coop_director','${C}');
    insert into public.listings (id, category, title, body, state_code, region, posted_by_account, posted_as)
      values ('${L}','class_offering','Latin I','A body with enough text.','TX','Austin','${A}','teacher'),
             ('${LM}','materials','Moderator item','A body with enough text.','TX','Austin','${M}','parent');
  `);

  await t.test("a forged waiver insert or re-accept is not stored as sent", () => {
    assert.match(failure(U_B, `insert into public.communication_waivers (account_id, version, sha256, accepted_at) values ('${B}','v1','\\x00','1999-01-01');`) ?? "", /not a waiver acceptance/);
    assert.equal(failure(U_B, `insert into public.communication_waivers (account_id, version, sha256, accepted_at) values ('${B}','2026-10-09.1',decode('d78753e725bf3e6e482dece488b3235088b68cb6ed9473c5eda74d041cc4254b','hex'),'1999-01-01');`), null);
    assert.equal(psql(`select accepted_at > now() - interval '1 day' from public.communication_waivers where account_id='${B}';`).trim(), "t");
    assert.equal(failure(U_B, `update public.communication_waivers set withdrawn_at=now() where account_id='${B}';`), null);
    assert.match(failure(U_B, `update public.communication_waivers set withdrawn_at=null, sha256='\\xdead' where account_id='${B}';`) ?? "", /not a waiver acceptance/);
  });

  await t.test("deleting a vouch withdraws the teacher listing", () => {
    assert.equal(psql(`select state from public.listings where id='${L}';`).trim(), "active");
    assert.equal(failure(U_DIR, `delete from public.coop_affiliations where account_id='${A}';`), null);
    assert.equal(psql(`select state from public.listings where id='${L}';`).trim(), "withdrawn");
  });

  await t.test("a moderator changes state, not words, and cannot reopen their own listing", () => {
    psql(`update public.listings set state='active' where id='${L}';`);
    assert.match(failure(U_MOD, `update public.listings set title='Rewritten title' where id='${L}';`) ?? "", /not its words/);
    assert.equal(failure(U_MOD, `update public.listings set state='removed' where id='${L}';`), null);
    psql(`update public.listings set state='removed' where id='${LM}';`);
    assert.match(failure(U_MOD, `update public.listings set state='active' where id='${LM}';`) ?? "", /nothing else/);
  });

  await t.test("bounds on junk input", () => {
    const post = (extra) => `insert into public.listings (category, title, body, state_code, region, posted_by_account, posted_as) values ('materials', ${extra.title ?? "'A title'"}, 'A body with enough text.', '${extra.state ?? "TX"}', '${extra.region ?? "Austin"}', '${M}', 'parent');`;
    assert.match(failure(U_MOD, post({ state: "zz" })) ?? "", /state_code_shape/);
    assert.match(failure(U_MOD, post({ region: "1600 Pennsylvania Ave" })) ?? "", /region_no_digits/);
    assert.match(failure(U_MOD, post({ title: "'     '" })) ?? "", /title_not_blank|check/);
    assert.match(failure(U_DIR, `update public.coop_listings set description = repeat('x', 5000) where id='${C}';`) ?? "", /description_length/);
    assert.match(failure(U_MOD, `insert into public.onboarding_checklists (account_id, persona, marked_steps) values ('${M}','parent', (select array_agg(g::text) from generate_series(1,60) g));`) ?? "", /steps_bounded|persona|check/);
  });
});
