import { Pool } from "pg";

import { poolTls } from "@/lib/db-ssl.mjs";

/**
 * Direct Postgres, for the `consent` schema only. Supabase does not expose that
 * schema through PostgREST, which is the separation parental-consent.md §4
 * requires; routing it through the SDK would undo it.
 */
declare global {
  var __consentPool: Pool | undefined;
}

export function consentPool(): Pool {
  const connectionString = process.env.DATABASE_URL;
  if (!connectionString) {
    throw new Error("DATABASE_URL is not set; the consent record needs direct Postgres.");
  }

  // Reused across hot reloads, which would otherwise open a pool per edit.
  const { connectionString: url, ssl } = poolTls(connectionString, { DATABASE_CA: process.env.DATABASE_CA });
  globalThis.__consentPool ??= new Pool({ connectionString: url, max: 4, ssl });

  return globalThis.__consentPool;
}
