// Run daily by the host's scheduler. Logs a count, never a row.
import pg from "pg";

const connectionString = process.env.DATABASE_URL;
const client = new pg.Client({
  connectionString,
  ssl: connectionString?.includes("localhost") ? undefined : { rejectUnauthorized: true },
});

try {
  await client.connect();
  const { rows } = await client.query("select public.expire_replies() as removed");
  console.log(`retention: removed ${rows[0].removed} replies`);
} catch (error) {
  console.error(`retention failed: ${error.code ?? "no code"}`);
  process.exitCode = 1;
} finally {
  await client.end();
}
