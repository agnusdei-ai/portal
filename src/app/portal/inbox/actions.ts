"use server";

import { revalidatePath } from "next/cache";

import { createClient } from "@/lib/supabase/server";

/**
 * Stops one person's later replies to your listings. Made from a reply id, so
 * you never learn who the account is; the database ignores a reply that is not
 * to one of your listings.
 */
export async function blockSender(formData: FormData): Promise<void> {
  const replyId = String(formData.get("reply_id") ?? "");
  if (!replyId) return;

  const supabase = await createClient();
  const { error } = await supabase.rpc("block_reply_sender", { target_reply: replyId });
  if (error) console.error("block sender:", error.message);

  revalidatePath("/portal/inbox");
}
