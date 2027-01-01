import test from "node:test";
import assert from "node:assert/strict";
import { readdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";

/**
 * Seat labels, consent data, licence tokens and message bodies never reach a
 * log (DECISIONS.md). The check is static and covers every logging call in
 * src: a call may not name a sensitive value, and the files that handle those
 * values may not log at all.
 */

const SENSITIVE = /label|licen[cs]e|token|secret|consent|notice|\bbod(?:y|ies)\b|repl(?:y|ies)|formData|\brecord\b|\brow\b|\bdata\b/i;
const NO_LOGGING = [
  "src/lib/consent", "src/lib/setup", "src/lib/billing", "src/lib/licence.ts",
  "src/lib/inbox", "src/app/setup", "src/app/api/webhooks/stripe",
];
const LOG_CALL = /\bconsole\s*\.\s*\w+\s*\(|\blogger\s*\.\s*\w+\s*\(|process\s*\.\s*std(?:out|err)\s*\.\s*write\s*\(/g;

function files(dir) {
  return readdirSync(dir).flatMap((name) => {
    const path = join(dir, name);
    return statSync(path).isDirectory() ? files(path) : /\.(ts|tsx|mjs)$/.test(name) ? [path] : [];
  });
}

/** Every logging call in the source, with its full argument text. */
export function logCalls(source) {
  const calls = [];
  for (const m of source.matchAll(LOG_CALL)) {
    let depth = 1;
    let i = m.index + m[0].length;
    const start = i;
    while (i < source.length && depth > 0) {
      if (source[i] === "(") depth++;
      else if (source[i] === ")") depth--;
      i++;
    }
    calls.push(source.slice(start, i - 1));
  }
  return calls;
}

test("the detector finds a call that would leak, so a clean result means something", () => {
  assert.equal(logCalls("console.error(`bad ${record.seat_label}`); x(1);").length, 1);
  assert.ok(SENSITIVE.test(logCalls("console.error(`bad ${record.seat_label}`)")[0]));
  assert.ok(SENSITIVE.test(logCalls("console.warn('t', licenceToken)")[0]));
  assert.ok(SENSITIVE.test(logCalls("logger.info(reply.body)")[0]));
  assert.ok(!SENSITIVE.test(logCalls("console.error('abuse event not recorded:', error)")[0]));
});

test("no logging call in src names a label, consent value, token or body", () => {
  const offenders = [];
  for (const file of files("src")) {
    for (const args of logCalls(readFileSync(file, "utf8"))) {
      if (SENSITIVE.test(args)) offenders.push(`${file}: ${args.trim().slice(0, 60)}`);
    }
  }
  assert.deepEqual(offenders, []);
});

test("the files that handle labels, consent, tokens and bodies do not log at all", () => {
  const offenders = [];
  for (const root of NO_LOGGING) {
    const list = statSync(root).isDirectory() ? files(root) : [root];
    for (const file of list) {
      if (logCalls(readFileSync(file, "utf8")).length) offenders.push(file);
    }
  }
  assert.deepEqual(offenders, []);
});
