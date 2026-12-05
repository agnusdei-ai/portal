import { X509Certificate } from "node:crypto";
import { test } from "node:test";
import assert from "node:assert/strict";

import { SUPABASE_ROOT_CA_2021, poolTls } from "../src/lib/db-ssl.mjs";

test("the bundled CA is Supabase's root and is still valid", () => {
  const cert = new X509Certificate(SUPABASE_ROOT_CA_2021);
  assert.match(cert.subject, /Supabase Root 2021 CA/);
  assert.ok(cert.ca);
  assert.ok(new Date(cert.validTo) > new Date(), "the bundled CA has expired");
});

test("a remote database verifies against the bundled CA", () => {
  const { ssl } = poolTls("postgresql://u:p@db.example.supabase.co:5432/postgres", {});
  assert.equal(ssl?.rejectUnauthorized, true);
  assert.deepEqual(ssl?.ca, [SUPABASE_ROOT_CA_2021]);
});

test("sslmode is stripped so it cannot override the ssl option", () => {
  for (const [input, want] of [
    ["postgresql://u:p@h:5432/postgres?sslmode=require", "postgresql://u:p@h:5432/postgres"],
    ["postgresql://u:p@h:5432/postgres?sslmode=require&pgbouncer=true", "postgresql://u:p@h:5432/postgres?pgbouncer=true"],
    ["postgresql://u:p@h:5432/postgres?pgbouncer=true&sslmode=verify-full", "postgresql://u:p@h:5432/postgres?pgbouncer=true"],
  ]) {
    assert.equal(poolTls(input, {}).connectionString, want);
  }
});

test("DATABASE_CA adds a CA and never replaces the bundled one", () => {
  const { ssl } = poolTls("postgresql://u:p@h:5432/postgres", { DATABASE_CA: "EXTRA" });
  assert.deepEqual(ssl?.ca, [SUPABASE_ROOT_CA_2021, "EXTRA"]);
});

test("localhost stays unencrypted", () => {
  assert.equal(poolTls("postgresql://u:p@localhost:5432/postgres", {}).ssl, undefined);
});
