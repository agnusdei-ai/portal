import test from "node:test";
import assert from "node:assert/strict";

import { dbHarness, loadModule } from "./helpers.mjs";

const { likePattern, searchFilters, SEARCH_MAX_LENGTH } = await loadModule(
  new URL("../src/lib/exchange/search.ts", import.meta.url),
);

test("an empty or blank query adds no filter", () => {
  assert.deepEqual(searchFilters(undefined), []);
  assert.deepEqual(searchFilters("   \u200b  "), []);
});

test("each word becomes one quoted title-or-body filter, capped at five words", () => {
  assert.deepEqual(searchFilters("saxon math"), [
    'title.ilike."%saxon%",body.ilike."%saxon%"',
    'title.ilike."%math%",body.ilike."%math%"',
  ]);
  assert.equal(searchFilters("a b c d e f g").length, 5);
});

test("the query is length-capped", () => {
  const words = searchFilters("x".repeat(SEARCH_MAX_LENGTH * 3));
  assert.equal(words.length, 1);
  assert.ok(words[0].length < SEARCH_MAX_LENGTH * 2 + 40);
});

test("commas, parentheses, quotes, and backslashes cannot end the quoted value", () => {
  const [filter] = searchFilters('a",body.eq.x),(title.eq.y\\');
  // Every quote inside the value is backslash-escaped; only the outer pair is bare.
  const bare = filter.match(/(?<!\\)"/g) ?? [];
  assert.equal(bare.length, 4);
});

test("wildcards are escaped", () => {
  assert.equal(likePattern("100%_"), "%100\\%\\_%");
});

const DB = "exchange_search_test";
const { psql, ready, bootstrap } = dbHarness(DB);
const USER = "11111111-1111-1111-1111-111111111111";
const ACC = "aaaaaaaa-0000-0000-0000-000000000001";

// The pattern reaches Postgres as the value PostgREST unquotes; a doubled quote
// is the only escaping a SQL literal needs here.
const matches = (word) =>
  psql(
    `select title from public.listings where title ilike '${likePattern(word).replace(/'/g, "''")}' order by title;`,
  )
    .split("\n")
    .filter(Boolean);

test(
  "ilike with the escaped pattern matches literally, including % and _",
  { skip: ready() ? false : "no local postgres; set TEST_DATABASE_URL" },
  () => {
    bootstrap();
    psql(`
      insert into auth.users (id, email) values ('${USER}','a@test.local');
      insert into public.accounts (id, owner_user_id) values ('${ACC}','${USER}');
      insert into public.account_participants (account_id, class) values ('${ACC}','parent');
      insert into public.communication_waivers (account_id, version, sha256) values ('${ACC}','v1','\\x00');
      insert into public.listings (category, title, body, state_code, region, posted_by_account, posted_as)
        select 'materials', t, 'Good condition, meeting centrally.', 'TX', 'Austin', '${ACC}', 'parent'
        from unnest(array['Saxon Math 7/6','100% cotton apron','100 percent plan','a_b kit','axb kit','back\\slash set']) t;
    `);
    assert.deepEqual(matches("saxon"), ["Saxon Math 7/6"]);
    assert.deepEqual(matches("100%"), ["100% cotton apron"]);
    assert.deepEqual(matches("a_b"), ["a_b kit"]);
    assert.deepEqual(matches("\\slash"), ["back\\slash set"]);
    assert.deepEqual(matches("%"), ["100% cotton apron"]);
  },
);
