import "server-only";

import { mfaSessionState } from "@/lib/auth/aal";
import { createClient } from "@/lib/supabase/server";

/**
 * The only way an operator reads a reply body (amendment 1, 4.5). The database
 * function checks the moderator role and writes the audit row before it
 * returns anything. The second factor is required here whether or not the
 * operator has enrolled one, unlike member writes, which only prompt.
 * Agent code must never import this module.
 */
export async function operatorReadReply(replyId: string, ticket: string): Promise<string> {
  const supabase = await createClient();

  const { currentLevel } = await mfaSessionState(supabase);
  if (currentLevel !== "aal2") {
    throw new Error("Operator reads need a second-factor session.");
  }

  const { data, error } = await supabase.rpc("operator_read_reply", {
    reply_id: replyId,
    ticket,
  });
  if (error) throw new Error("The operator read was refused.");
  return data as string;
}
