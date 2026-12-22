import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

import { dbHarness } from "./helpers.mjs";

const DB = "service_role_grants_test";
const { psql, ready, bootstrap } = dbHarness(DB);

const U = "11111111-1111-1111-1111-111111111111";
const A = "aaaaaaaa-0000-0000-0000-000000000001";
const L = "bbbbbbbb-0000-0000-0000-000000000001";
const R = "cccccccc-0000-0000-0000-000000000001";

const asService = (sql) =>
  psql(`set role service_role; ${sql}`);
const refused = (sql) => {
  try {
    asService(sql);
    return null;
  } catch (err) {
    return String(err.stderr ?? err.message);
  }
};

test(
  "on a project with no default grants, the server's moderation and abuse paths still work, and no more",
  { skip: ready() ? false : "no local postgres; set TEST_DATABASE_URL" },
  async (t) => {
    bootstrap();
    psql(`
      insert into auth.users (id, email) values ('${U}','a@t.local');
      insert into public.accounts (id, owner_user_id) values ('${A}','${U}');
      insert into public.account_participants (account_id, class) values ('${A}','parent');
      insert into public.communication_waivers (account_id, version, sha256)
        select '${A}', version, sha256 from public.waiver_versions limit 1;
      insert into public.listings (id, category, title, body, state_code, region, posted_by_account, posted_as, expires_at)
        values ('${L}','materials','A listing','Plenty of detail here.','TX','Austin','${A}','parent', now() + interval '10 days');
      insert into public.user_roles (user_id, role) values ('${U}','moderator');
      insert into public.listing_reports (id, listing_id, reason) values ('${R}','${L}','looks wrong');
    `);

    // Hosted posture: the stub harness grants service_role everything; take it
    // all back, then restore only what the earlier migrations granted there
    // (0008's SELECT) and run this migration's grants.
    psql(`
      alter role service_role bypassrls;
      revoke all on all tables in schema public from service_role;
      grant select on public.listings, public.listing_replies, public.listing_reports to service_role;
    `);
    psql(readFileSync("supabase/migrations/0021_service_role_grants.sql", "utf8"));

    await t.test("moderation can close a report and remove a listing", () => {
      asService(`update public.listing_reports set resolved_at = now(), resolved_by = '${U}', resolution = 'dismissed' where id = '${R}';`);
      asService(`update public.listings set state = 'removed' where id = '${L}';`);
      assert.equal(psql(`select resolution from public.listing_reports where id = '${R}';`).trim(), "dismissed");
      assert.equal(psql(`select state from public.listings where id = '${L}';`).trim(), "removed");
    });

    await t.test("a listing can only be removed, and a report only closed in a moderator's name", () => {
      const L2 = "bbbbbbbb-0000-0000-0000-000000000002";
      const R2 = "cccccccc-0000-0000-0000-000000000002";
      const U2 = "22222222-2222-2222-2222-222222222222";
      psql(`
        insert into auth.users (id, email) values ('${U2}','b@t.local');
        insert into public.listings (id, category, title, body, state_code, region, posted_by_account, posted_as, expires_at)
          values ('${L2}','materials','Second','Plenty of detail here.','TX','Austin','${A}','parent', now() + interval '10 days');
        insert into public.listing_reports (id, listing_id, reason) values ('${R2}','${L2}','also wrong');
      `);
      assert.match(refused(`update public.listings set state = 'active' where id = '${L}';`) ?? "", /may only remove/);
      assert.match(refused(`update public.listings set state = 'withdrawn' where id = '${L2}';`) ?? "", /may only remove/);
      assert.match(refused(`update public.listing_reports set resolved_at = now(), resolved_by = null, resolution = 'dismissed' where id = '${R2}';`) ?? "", /moderator/);
      assert.match(refused(`update public.listing_reports set resolved_at = now(), resolved_by = '${U2}', resolution = 'dismissed' where id = '${R2}';`) ?? "", /moderator/);
      assert.equal(refused(`update public.listing_reports set resolved_at = now(), resolved_by = '${U}', resolution = 'dismissed' where id = '${R2}';`), null);
    });

    await t.test("the abuse record can be written and the account lookup works", () => {
      asService(`insert into public.abuse_events (account_id, kind, action) values ('${A}','rate_limit','blocked');`);
      assert.equal(asService(`select id from public.accounts where owner_user_id = '${U}';`).trim().split("\n").pop(), A);
    });

    await t.test("and nothing wider: no content edits, deletes, inserts or other columns", () => {
      assert.match(refused(`update public.listings set title = 'x' where id = '${L}';`) ?? "", /permission denied/);
      assert.match(refused(`update public.listing_reports set reason = 'xyz' where id = '${R}';`) ?? "", /permission denied/);
      assert.match(refused(`delete from public.listings where id = '${L}';`) ?? "", /permission denied/);
      assert.match(refused(`insert into public.listing_reports (listing_id, reason) values ('${L}','abc');`) ?? "", /permission denied/);
      assert.match(refused(`select id, created_at from public.accounts limit 1;`) ?? "", /permission denied/);
      assert.match(refused(`update public.accounts set owner_user_id = owner_user_id;`) ?? "", /permission denied/);
      assert.match(refused(`select * from public.abuse_events;`) ?? "", /permission denied/);
    });
  },
);
