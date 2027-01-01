/**
 * Structural guard on the exchange server actions' security composition.
 *
 * The exchange actions carry two gates composed with account resolution:
 * requireAal2() (MFA assurance, PR #6) → currentAccountId() (the shared
 * account resolver) → requireVerifiedAccount(accountId) (verified-adult
 * gate, PR #7). A refactor that silently drops any of these must fail
 * here rather than merge quietly. New exported actions must be classified
 * below — the enumeration assertion forces that decision to be conscious.
 */
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { dirname, join } from "node:path";
import test from "node:test";
import assert from "node:assert/strict";

const HERE = dirname(fileURLToPath(import.meta.url));
const SOURCE = join(HERE, "..", "src", "lib", "exchange", "actions.ts");

/** Every exported async server action in the module, in source order. */
function exportedActions(source) {
  return [...source.matchAll(/export async function (\w+)\(/g)].map((m) => m[1]);
}

/** The body of one action: from its declaration to the next one (or EOF). */
function actionBody(source, name) {
  const start = source.indexOf(`export async function ${name}(`);
  if (start === -1) return null;
  const rest = source.slice(start + 1);
  const next = rest.search(/export async function \w+\(/);
  return next === -1 ? rest : rest.slice(0, next);
}

test("every exported exchange action is classified in this guard", () => {
  const source = readFileSync(SOURCE, "utf8");
  assert.deepEqual(
    exportedActions(source),
    ["createListing", "replyToListing", "reportListing"],
    "A new exchange action was added without classifying its gates in tests/exchange-gates.test.mjs — participation actions need requireAal2 + requireVerifiedAccount; report-style intake needs attribution.",
  );
});

test("participation actions carry AAL2, account resolution, and the verified-adult gate, in order", () => {
  const source = readFileSync(SOURCE, "utf8");
  for (const name of ["createListing", "replyToListing"]) {
    const body = actionBody(source, name);
    assert.ok(body, `${name} vanished from ${SOURCE}`);
    const aal2 = body.indexOf("requireAal2()");
    const resolved = body.indexOf("currentAccountId()");
    const verified = body.indexOf("requireVerifiedAccount(accountId)");
    assert.ok(aal2 !== -1, `${name} no longer requires an AAL2 session`);
    assert.ok(resolved !== -1, `${name} no longer resolves the account through currentAccountId`);
    assert.ok(verified !== -1, `${name} no longer requires a verified adult`);
    assert.ok(body.includes("waiverAccepted(accountId)"), `${name} no longer requires the waiver`);
    assert.ok(
      aal2 < resolved && resolved < verified,
      `${name}'s gates are out of order: AAL2 must precede account resolution, which must precede the verified-adult gate`,
    );
  }
});

test("reporting needs AAL2 and an account, but not the waiver or the verified-adult gate", () => {
  const body = actionBody(readFileSync(SOURCE, "utf8"), "reportListing");
  const aal2 = body.indexOf("requireAal2()");
  const resolved = body.indexOf("currentAccountId()");
  assert.ok(aal2 !== -1 && resolved !== -1 && aal2 < resolved, "reportListing needs AAL2, then account resolution");
  assert.ok(
    !body.includes("requireVerifiedAccount") && !body.includes("waiverAccepted"),
    "someone who withdrew the waiver must still be able to report abuse",
  );
});

test("closing a listing needs AAL2 and can only name the caller's own listing", () => {
  const source = readFileSync("src/lib/exchange/close-action.ts", "utf8");
  assert.ok(source.indexOf("requireAal2()") !== -1, "closeListing no longer requires an AAL2 session");
  assert.ok(
    source.includes('rpc("close_my_listings"'),
    "closeListing must go through the database function that filters on the caller's own account",
  );
  assert.ok(!/\.from\("listings"\)/.test(source), "closeListing must not update listings directly");

  const waiver = readFileSync("src/lib/exchange/waiver-actions.ts", "utf8");
  assert.ok(
    waiver.includes('rpc("close_my_listings")') && !/from\("listings"\)/.test(waiver),
    "withdrawing the waiver must close only the caller's own listings, through the function",
  );
});
