// Liveness only. It answers "is the process up"; it never touches the database
// or any provider, so it cannot leak their state, and it names no build.
export const dynamic = "force-dynamic";

export function GET() {
  return Response.json({ status: "ok" }, { headers: { "Cache-Control": "no-store" } });
}
