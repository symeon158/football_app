import "server-only";

import { createClient } from "@/lib/supabase/server";
import type { LeagueRules } from "@/lib/validation/league";

/** The leagues the viewer is a member of (RLS shows no others), newest first. */
export async function getLeagues() {
  const supabase = await createClient();
  const [leagues, limits] = await Promise.all([
    supabase.from("leagues").select("id, name, rules, owner_id, league_members(count)").order("created_at", { ascending: false }),
    supabase.rpc("league_limits").single(),
  ]);
  if (leagues.error) throw new Error(`Failed to load leagues: ${leagues.error.message}`);
  if (limits.error) throw new Error(`Failed to load leagues: ${limits.error.message}`);
  return {
    leagues: leagues.data.map((l) => ({ id: l.id, name: l.name, rules: l.rules as LeagueRules, ownerId: l.owner_id, members: l.league_members[0]?.count ?? 0 })),
    limits: limits.data,
  };
}

/** One league with its members; null when it does not exist or the viewer is not a member. */
export async function getLeague(id: string) {
  const supabase = await createClient();
  const [league, started, limits] = await Promise.all([
    supabase.from("leagues").select("id, name, rules, owner_id, league_members(user_id, joined_at, profiles(username, level))").eq("id", id).maybeSingle(),
    supabase.rpc("league_started", { p_league: id }),
    supabase.rpc("league_limits").single(),
  ]);
  for (const r of [league, started, limits]) if (r.error) throw new Error(`Failed to load league: ${r.error.message}`);
  if (!league.data) return null;
  const { name, rules, owner_id: ownerId, league_members } = league.data;
  return {
    id,
    name,
    rules: rules as LeagueRules,
    ownerId,
    started: started.data === true,
    maxMembers: limits.data!.members,
    members: [...league_members]
      .sort((a, b) => a.joined_at.localeCompare(b.joined_at))
      .map((m) => ({ userId: m.user_id, username: m.profiles?.username ?? "A manager", level: m.profiles?.level ?? 1 })),
  };
}

/** Name and rules as they are stored right now (for a kick-off); null when the viewer is not a member. */
export async function getLeagueRules(id: string) {
  const supabase = await createClient();
  const { data, error } = await supabase.from("leagues").select("name, rules").eq("id", id).maybeSingle();
  if (error) throw new Error(`Failed to load league: ${error.message}`);
  return data;
}
