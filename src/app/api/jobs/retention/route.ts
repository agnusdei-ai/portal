import { timingSafeEqual } from "node:crypto";

import { NextResponse, type NextRequest } from "next/server";

import { createServiceClient } from "@/lib/supabase/server";

/**
 * The daily retention job: expire listings, then purge replies past 12 months
 * that both parties have not kept. Called by the host's scheduler with a shared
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
  const purged = await db.rpc("purge_expired_replies");

  if (expired.error || purged.error) {
    console.error(
      `retention job failed: ${expired.error?.code ?? "ok"} ${purged.error?.code ?? "ok"}`,
    );
    return NextResponse.json({ error: "job failed" }, { status: 500 });
  }

  console.log(
    `retention job: ${expired.data} listings expired, ${purged.data} replies purged`,
  );
  return NextResponse.json({ listingsExpired: expired.data, repliesPurged: purged.data });
}
