import { NextResponse } from "next/server";

import { createClient } from "@/lib/supabase/server";

/**
 * A member's own data as one JSON file. Everything is read through the member's
 * session, so row-level security is the whole permission check: nothing here can
 * return another account's rows. Replies are limited to the member's own; what
 * other people wrote to them is theirs, not part of this export.
 */
export async function GET() {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) return new NextResponse("Sign in to download your data.", { status: 401 });

  const own = <T extends { mine: boolean }>(rows: T[] | null) => (rows ?? []).filter((r) => r.mine);

  const [account, seats, participants, waivers, verification, bookmarks, checklists, listings, replies] =
    await Promise.all([
      supabase.from("accounts").select("*").maybeSingle(),
      supabase.from("seats").select("*"),
      supabase.from("account_participants").select("*"),
      supabase.from("communication_waivers").select("*"),
      supabase.from("verification_attestations").select("state"),
      supabase.from("bookmarks").select("*"),
      supabase.from("onboarding_checklists").select("*"),
      supabase.from("listings_v").select("*").eq("mine", true),
      supabase.from("listing_replies_v").select("*").eq("mine", true),
    ]);

  const body = {
    exported_at: new Date().toISOString(),
    account: account.data,
    sign_in: { email: user.email ?? null, phone: user.phone || null },
    seats: seats.data ?? [],
    participants: participants.data ?? [],
    exchange_waivers: waivers.data ?? [],
    identity_check: (verification.data ?? [])[0]?.state ?? null,
    bookmarks: bookmarks.data ?? [],
    onboarding: checklists.data ?? [],
    listings: own(listings.data),
    replies_you_sent: own(replies.data),
  };

  return new NextResponse(JSON.stringify(body, null, 2), {
    headers: {
      "content-type": "application/json",
      "content-disposition": 'attachment; filename="agnus-dei-my-data.json"',
      "cache-control": "no-store",
    },
  });
}
