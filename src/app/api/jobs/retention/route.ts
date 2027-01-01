import { timingSafeEqual } from "node:crypto";

import { NextResponse, type NextRequest } from "next/server";

import { createServiceClient } from "@/lib/supabase/server";

/**
 * The daily retention job: expire listings, then purge threads whose newest reply is
 * past 12 months and that both parties have not kept. Called by the host's scheduler with a shared
 * secret. It logs counts only, because the rows it touches are message bodies
 * and account ids.
 */
export async function POST(req: NextRequest) {
  const secret = process.env.JOBS_SECRET;
  const given = Buffer.from(req.headers.get("x-jobs-secret") ?? "");
  const want = Buffer.from(secret ?? "");

  if (!secret || given.length !== want.length || !timingSafeEqual(given, want)) {
    return NextResponse.json({ error: "unauthorized" }, { status: 401 });
  }

  const db = createServiceClient();
  const expired = await db.rpc("expire_listings");
  const purged = expired.error ? null : await db.rpc("purge_expired_replies");

  const listingsExpired = expired.data ?? 0;
  if (!purged || purged.error) {
    console.error(
      `retention job failed: ${listingsExpired} listings expired, code ${expired.error?.code ?? purged?.error?.code ?? "unknown"}`,
    );
    return NextResponse.json({ error: "job failed" }, { status: 500 });
  }

  const messagesPurged = purged.data ?? 0;
  console.log(`retention job: ${listingsExpired} listings expired, ${messagesPurged} messages purged`);
  return NextResponse.json({ listingsExpired, repliesPurged: messagesPurged });
}
