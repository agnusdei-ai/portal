import { createClient } from "@/lib/supabase/server";

/**
 * The signed-in user's id when they hold the moderator role, otherwise null.
 * The role is read with the caller's own session (RLS: "read own roles"), so a
 * user cannot claim it; the moderation actions then act under the service role.
 */
export async function moderatorId(): Promise<string | null> {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) return null;

  const { data } = await supabase
    .from("user_roles")
    .select("role")
    .eq("user_id", user.id)
    .eq("role", "moderator")
    .maybeSingle();

  return data ? user.id : null;
}
