"use server";

import { z } from "zod";
import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";

import { createClient } from "@/lib/supabase/server";
import { requireAal2 } from "@/lib/auth/enforcement";

/**
 * The author closes their own listing. It stops being shown and takes no more
 * replies; the row stays, because a fraud review needs the record. The
 * database function filters on the caller's own account (0009), so a forged
 * id closes nothing.
 */
export async function closeListing(formData: FormData): Promise<void> {
  await requireAal2();

  const listingId = String(formData.get("listing_id") ?? "");
  if (!z.string().uuid().safeParse(listingId).success) return;

  const supabase = await createClient();
  await supabase.rpc("close_my_listings", { target: listingId });

  revalidatePath("/exchange");
  revalidatePath("/portal/inbox");
  redirect("/exchange?closed=1");
}
