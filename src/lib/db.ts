import { Pool, type QueryResult, type QueryResultRow } from "pg";

/**
 * Direct Postgres, for consent ceremony code. Supabase does not expose the
 * `consent` schema through PostgREST, which is the separation
 * parental-consent.md §4 requires; routing it through the SDK would undo it.
 */
declare global {
  var __consentPool: Pool | undefined;
}

function consentPool(): Pool {
  const connectionString = process.env.DATABASE_URL;
  if (!connectionString) {
    throw new Error("DATABASE_URL is not set; the consent record needs direct Postgres.");
  }

  // Reused across hot reloads, which would otherwise open a pool per edit.
  globalThis.__consentPool ??= new Pool({
    connectionString,
    max: 4,
    ssl: connectionString.includes("localhost") ? undefined : { rejectUnauthorized: true },
  });

  return globalThis.__consentPool;
}

/**
 * A Postgres error carries the failing row in `detail`, seat label included, and
 * an uncaught error is logged whole. Only the code and constraint may leave.
 */
export async function consentQuery<Row extends QueryResultRow>(
  text: string,
  values: unknown[],
): Promise<QueryResult<Row>> {
  try {
    return await consentPool().query<Row>(text, values);
  } catch (error) {
    const { code, constraint } = error as { code?: string; constraint?: string };
    throw new Error(`consent query failed: ${code ?? "no code"} ${constraint ?? ""}`.trim());
  }
}
