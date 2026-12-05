"use server";

import { redirect } from "next/navigation";

import { createAdminClient } from "@/lib/abuse/admin";
import { createClient } from "@/lib/supabase/server";
import { demoAccount } from "@/lib/auth/demo.mjs";

/**
 * Demo sign-in: a server-minted magic-link token for one of the seeded
 * synthetic accounts, redeemed at once so the session cookie is set. Refuses
 * unless DEMO_MODE=1, and only ever the three accounts in demo.mjs.
 */
export async function demoSignIn(formData: FormData) {
  const account = demoAccount(String(formData.get("account") ?? ""), process.env);
  if (!account) redirect("/login?error=1");

  let admin;
  try {
    admin = createAdminClient();
  } catch (e) {
    console.error("demo sign-in:", e instanceof Error ? e.message : e);
    redirect("/login?error=1");
  }
  const { data, error } = await admin.auth.admin.generateLink({
    type: "magiclink",
    email: account.email,
  });
  const tokenHash = data?.properties?.hashed_token;
  if (error || !tokenHash) {
    console.error("demo sign-in: generateLink failed:", error?.message ?? "no token returned");
    redirect("/login?error=1");
  }

  const supabase = await createClient();
  const { error: verifyError } = await supabase.auth.verifyOtp({
    token_hash: tokenHash,
    type: "magiclink",
  });
  if (verifyError) {
    console.error("demo sign-in: verifyOtp failed:", verifyError.message);
    redirect("/login?error=1");
  }

  redirect("/portal");
}
