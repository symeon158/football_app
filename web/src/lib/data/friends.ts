import "server-only";

import { createClient } from "@/lib/supabase/server";

export type Friend = { userId: string; username: string; name: string; avatarKey: string; level: number };
type Row = { user_id: string; username: string; display_name: string | null; avatar_key: string; level: number };
const person = (r: Row): Friend => ({ userId: r.user_id, username: r.username, name: r.display_name ?? r.username, avatarKey: r.avatar_key, level: r.level });

/** The viewer's friends, by name. */
export async function getFriends(): Promise<Friend[]> {
  const { data, error } = await (await createClient()).rpc("get_friends");
  if (error) throw new Error(`Failed to load friends: ${error.message}`);
  return data.map(person);
}

/** Everything for the page of friends. */
export async function getFriendsPage() {
  const supabase = await createClient();
  const [code, friends, requests, suggestions] = await Promise.all([supabase.rpc("my_friend_code"), getFriends(), supabase.rpc("get_friend_requests"), supabase.rpc("friend_suggestions")]);
  for (const r of [code, requests, suggestions]) if (r.error) throw new Error(`Failed to load friends: ${r.error.message}`);
  return {
    code: code.data!,
    friends,
    asking: requests.data!.filter((r) => r.incoming).map(person),
    asked: requests.data!.filter((r) => !r.incoming).map(person),
    suggestions: suggestions.data!.map((r) => ({ ...person(r), league: r.league as string | null })),
  };
}

/** Whose code this is; null when it is nobody's (any more). */
export async function getFriendInvitation(code: string) {
  const { data, error } = await (await createClient()).rpc("friend_invitation", { p_code: code }).maybeSingle();
  if (error) throw new Error(`Failed to load friend code: ${error.message}`);
  return data && { username: data.username, name: (data.display_name as string | null) ?? data.username, avatarKey: data.avatar_key, level: data.level, mine: data.mine, friends: data.friends };
}

export const FRIEND_STATES = ["me", "friends", "asked", "asks", "none"] as const;
export type FriendState = (typeof FRIEND_STATES)[number];
/** What the viewer and this manager are to each other. */
export async function getFriendState(username: string): Promise<FriendState> {
  const { data, error } = await (await createClient()).rpc("friend_state", { p_username: username });
  if (error) throw new Error(`Failed to load friends: ${error.message}`);
  return FRIEND_STATES.find((s) => s === data) ?? "none";
}

/** The same for several at once (the members of a league), by user id. Whoever is missing is a stranger. */
export async function getFriendStates(): Promise<Map<string, FriendState>> {
  const supabase = await createClient();
  const [friends, requests] = await Promise.all([getFriends(), supabase.rpc("get_friend_requests")]);
  if (requests.error) throw new Error(`Failed to load friends: ${requests.error.message}`);
  return new Map<string, FriendState>([...friends.map((f) => [f.userId, "friends"] as const), ...requests.data.map((r) => [r.user_id, r.incoming ? "asks" : "asked"] as const)]);
}
