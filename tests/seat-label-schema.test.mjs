import test from "node:test";
import assert from "node:assert/strict";

import { dbHarness } from "./helpers.mjs";

const { psql, ready, bootstrap } = dbHarness("seat_label_schema_test");
const ADULT = "11111111-1111-1111-1111-111111111111";

const insert = (label) =>
  psql(`insert into consent.consent_records (owner_user_id, notice_version, notice_acknowledged_at, seat_label)
        values ('${ADULT}','v1',now(),'${label}');`);

test("the consent record holds an opaque seat label, not a child name", { skip: ready() ? false : "no local postgres" }, async (t) => {
  bootstrap();
  psql(`insert into auth.users (id) values ('${ADULT}');
        insert into consent.notice_versions (version, sha256) values ('v1','\\x00');`);

  await t.test("the name column is gone and no second label column or history exists", () => {
    assert.equal(
      psql(`select table_name || '.' || column_name from information_schema.columns
            where table_schema in ('public','consent') and column_name ~ 'child|seat_label|label_history';`).trim(),
      "consent_records.seat_label",
    );
  });

  await t.test("the consent evidence stays", () => {
    const columns = psql(`select column_name from information_schema.columns
                          where table_schema='consent' and table_name='consent_records';`);
    for (const kept of ["owner_user_id", "notice_version", "notice_acknowledged_at"]) {
      assert.match(columns, new RegExp(kept));
    }
  });

  await t.test("only <word>.<code> is accepted", () => {
    insert("lantern.k7q2");
    for (const bad of ["Cecilia", "cecilia", "lantern.k7q0", "lantern.k7", "Lantern.k7q2"]) {
      assert.throws(() => insert(bad), /seat_label_format/, bad);
    }
  });

  await t.test("a code is unique per adult", () => {
    assert.throws(() => insert("harbor.k7q2"), /consent_records_seat_code_idx/);
  });
});
