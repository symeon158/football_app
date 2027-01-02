import "server-only";

import { toUserMessage } from "@/lib/errors";
import { createAdminClient } from "@/lib/supabase/admin";

/**
 * Asked before every match that the server opens: why none may begin now, in words, or null.
 * `others` play along. (If the question itself fails nobody is stopped: the match that follows
 * needs the same database.)
 */
export async function timeIsUp(userId: string, others: string[] = []): Promise<string | null> {
  const { data, error } = await createAdminClient().rpc("may_play", { p_users: [userId, ...others] });
  if (error) console.error("Could not ask for the play time:", error.message);
  return data ? toUserMessage({ message: data }) : null;
}
