// Liveness only. It answers "is the process up" and names the build; it never
// touches the database or any provider, so it cannot leak their state.
export const dynamic = "force-dynamic";

export function GET() {
  return Response.json(
    { status: "ok", build: process.env.BUILD_ID ?? "dev" },
    { headers: { "Cache-Control": "no-store" } },
  );
}
