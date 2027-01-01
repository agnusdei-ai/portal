import test from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";

import { dbHarness } from "./helpers.mjs";

const DB = "retention_test";
const { psql, failure, ready, bootstrap } = dbHarness(DB);
const skip = ready() && process.env.TEST_DATABASE_URL ? false : "set TEST_DATABASE_URL";

test("replies older than 12 months are removed, and only a count is logged", { skip }, () => {
  bootstrap();
  psql(`insert into auth.users (id) values ('11111111-1111-1111-1111-111111111111');
        insert into public.accounts (id, owner_user_id) values ('aaaaaaaa-0000-0000-0000-000000000001','11111111-1111-1111-1111-111111111111');
        insert into public.account_participants (account_id, class) values ('aaaaaaaa-0000-0000-0000-000000000001','parent');
        insert into public.communication_waivers (account_id, version, sha256) values ('aaaaaaaa-0000-0000-0000-000000000001','v1','\\x00');
        insert into public.listings (id, category, title, body, state_code, region, posted_by_account, posted_as)
          values ('bbbbbbbb-0000-0000-0000-000000000001','materials','Synthetic set','Synthetic listing text.','TX','North','aaaaaaaa-0000-0000-0000-000000000001','parent');
        insert into public.listing_replies (listing_id, from_account, body, created_at) values
          ('bbbbbbbb-0000-0000-0000-000000000001','aaaaaaaa-0000-0000-0000-000000000001','zzsentinel old', now() - interval '13 months'),
          ('bbbbbbbb-0000-0000-0000-000000000001','aaaaaaaa-0000-0000-0000-000000000001','zzsentinel new', now() - interval '11 months');`);

  assert.match(
    failure("11111111-1111-1111-1111-111111111111", "select public.expire_replies();"),
    /permission denied/,
  );

  const output = execFileSync("node", ["tools/retention.mjs"], {
    encoding: "utf8",
    env: { ...process.env, DATABASE_URL: `${process.env.TEST_DATABASE_URL.replace(/\/+$/, "")}/${DB}` },
  });
  assert.equal(output, "retention: removed 1 replies\n");
  assert.equal(psql("select body from public.listing_replies;").trim(), "zzsentinel new");
});
