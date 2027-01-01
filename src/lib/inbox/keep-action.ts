"use server";

import { z } from "zod";
import { revalidatePath } from "next/cache";

import { createClient } from "@/lib/supabase/server";
import { requireAal2 } from "@/lib/auth/enforcement";

/**
 * Keep a conversation past the 12-month purge, or stop keeping it. The
 * database function checks the caller is a party to the thread (0011), so a
 * forged id changes nothing.
 */
export async function keepThread(formData: FormData): Promise<void> {
  await requireAal2();

  const threadId = String(formData.get("thread_id") ?? "");
  if (!z.string().uuid().safeParse(threadId).success) return;

  const supabase = await createClient();
  await supabase.rpc("keep_my_thread", {
    target: threadId,
    keep: formData.get("keep") === "true",
  });

  revalidatePath("/portal/inbox");
}
