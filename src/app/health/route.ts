/** Liveness for the host's checks. No database call, and nothing about anyone. */
export const dynamic = "force-dynamic"; // a cached liveness answer proves nothing

export function GET() {
  return Response.json({ ok: true });
}
