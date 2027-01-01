import test from "node:test";
import assert from "node:assert/strict";

import { dbHarness } from "./helpers.mjs";

const { psql, failure, ready, bootstrap } = dbHarness("operator_audit_test");
const [OPERATOR, MEMBER] = ["11111111-1111-1111-1111-111111111111", "22222222-2222-2222-2222-222222222222"];
const ACC = "aaaaaaaa-0000-0000-0000-000000000001";
const LISTING = "bbbbbbbb-0000-0000-0000-000000000001";

const as = (sub, aal, sql) =>
  psql(`set role authenticated; set request.jwt.claims = '${JSON.stringify({ sub, aal })}';\n${sql}`)
    .split("\n").filter((line) => line && line !== "SET").join("\n");
const read = (ticket = "null") => `select body from public.operator_read_replies('${LISTING}', ${ticket});`;
const audits = () => psql("select count(*) from public.operator_reads;").trim();

test("every operator read of a reply is justified and audited", { skip: ready() ? false : "no local postgres" }, async (t) => {
  bootstrap();
  psql(`insert into auth.users (id) values ('${OPERATOR}'), ('${MEMBER}');
        insert into public.user_roles (user_id, role) values ('${OPERATOR}','moderator');
        insert into public.accounts (id, owner_user_id) values ('${ACC}','${MEMBER}');
        insert into public.account_participants (account_id, class) values ('${ACC}','parent');
        insert into public.communication_waivers (account_id, version, sha256) values ('${ACC}','v1','\\x00');
        insert into public.listings (id, category, title, body, state_code, region, posted_by_account, posted_as)
          values ('${LISTING}','materials','Synthetic set','Synthetic listing text.','TX','North','${ACC}','parent');
        insert into public.listing_replies (listing_id, from_account, body) values ('${LISTING}','${ACC}','synthetic reply');`);

  await t.test("refused without the role, the second factor, or a reason", () => {
    assert.throws(() => as(MEMBER, "aal2", read("'T-100'")), /only a moderator/);
    assert.throws(() => as(OPERATOR, "aal1", read("'T-100'")), /second factor/);
    assert.throws(() => as(OPERATOR, "aal2", read()), /report or a support ticket/);
    assert.equal(audits(), "0");
  });

  await t.test("a ticket or an open report allows it, one audit row per reply", () => {
    assert.equal(as(OPERATOR, "aal2", read("'T-100'")), "synthetic reply");
    psql(`insert into public.listing_reports (listing_id, reason) values ('${LISTING}','synthetic report');`);
    assert.equal(as(OPERATOR, "aal2", read()), "synthetic reply");
    assert.equal(audits(), "2");
  });

  await t.test("no other path reads a body or edits the audit", () => {
    assert.throws(() => psql("set role service_role; select body from public.listing_replies;"), /permission denied/);
    assert.throws(() => psql("set role service_role; delete from public.operator_reads;"), /permission denied/);
    assert.match(failure(OPERATOR, "update public.operator_reads set ticket_ref = null;"), /permission denied/);
  });
});
