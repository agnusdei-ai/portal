import test from "node:test";
import assert from "node:assert/strict";

import { dbHarness } from "./helpers.mjs";

const { psql, asUser, failure, ready, bootstrap } = dbHarness("catalog_test");
const [HUMAN, MEMBER] = ["11111111-1111-1111-1111-111111111111", "22222222-2222-2222-2222-222222222222"];

const stage = (url, extra = "'https://publisher.example/list', 'run-1'") =>
  psql(`insert into public.catalog_candidates (kind, title, publisher, subject, url, faith_content, source_url, run_id)
        values ('curriculum','Synthetic Logic One','Example Press','Logic','${url}',false,${extra}) returning id;`)
    .split("\n")[0];
const publish = (id) => `select public.review_candidate('${id}', true);`;

test("only a human moderator publishes, and no role writes the catalog itself", { skip: ready() ? false : "no local postgres" }, async (t) => {
  bootstrap();
  psql(`insert into auth.users (id) values ('${HUMAN}'), ('${MEMBER}');
        insert into public.user_roles (user_id, role) values ('${HUMAN}','moderator');`);
  const id = stage("https://publisher.example/logic");

  await t.test("a record needs a source and is staged once", () => {
    assert.throws(() => stage("https://publisher.example/other", "null, 'run-1'"), /source_url/);
    assert.throws(() => stage("https://publisher.example/logic"), /duplicate key/);
  });

  await t.test("neither a member nor the service role can publish", () => {
    assert.match(failure(MEMBER, publish(id)), /only a moderator/);
    assert.throws(() => psql(`set role service_role; ${publish(id)}`), /only a moderator/);
    for (const role of ["service_role", "authenticated", "anon"]) {
      for (const table of ["curricula", "resource_links"]) {
        assert.equal(psql(`select has_table_privilege('${role}','public.${table}','insert')
                              or has_table_privilege('${role}','public.${table}','update');`).trim(), "f", `${role} ${table}`);
      }
    }
  });

  await t.test("approval publishes once, names the approver, and claims no Bede support", () => {
    asUser(HUMAN, publish(id));
    assert.equal(
      psql("select slug, bede_support is null, url from public.curricula;").trim(),
      "example-press-synthetic-logic-one|t|https://publisher.example/logic",
    );
    assert.equal(psql(`select status, reviewed_by from public.catalog_candidates;`).trim(), `published|${HUMAN}`);
    assert.match(failure(HUMAN, publish(id)), /no staged candidate/);
  });
});
