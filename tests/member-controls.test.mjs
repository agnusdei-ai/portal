import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const read = (p) => readFileSync(new URL(`../${p}`, import.meta.url), "utf8");

test("moderation is moderator-only on the page and in the action, and records who decided", () => {
  const page = read("src/app/portal/moderation/page.tsx");
  const actions = read("src/app/portal/moderation/actions.ts");
  const guard = read("src/lib/moderation/guard.ts");
  assert.match(page, /if \(!\(await moderatorId\(\)\)\) notFound\(\)/);
  assert.match(actions, /const moderator = await moderatorId\(\);\n  if \(!moderator\) return;/);
  assert.match(actions, /resolved_by: moderator/);
  assert.match(actions, /decision !== "dismiss" && decision !== "remove"/);
  // The role comes from the caller's own session, never from a form field.
  assert.match(guard, /eq\("role", "moderator"\)/);
  assert.doesNotMatch(guard, /formData/);
});

test("blocking is made from a reply id, never an account id", () => {
  const actions = read("src/app/portal/inbox/actions.ts");
  assert.match(actions, /rpc\("block_reply_sender", \{ target_reply: replyId \}\)/);
  assert.doesNotMatch(actions, /from_account|blocked_account|createAdminClient/);
});

test("the data export reads only through the member's own session and never the poster column", () => {
  const route = read("src/app/portal/settings/export/route.ts");
  assert.match(route, /status: 401/);
  assert.doesNotMatch(route, /createAdminClient|service/i);
  assert.doesNotMatch(route, /posted_by_account|from_account/);
  assert.match(route, /no-store/);
});
